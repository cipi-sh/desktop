use std::error::Error;
use std::fmt;
use std::path::Path;

use reqwest::header::{CONTENT_TYPE, LOCATION};
use reqwest::{RequestBuilder, Response};
use serde_json::{json, Value};
use tokio::io::AsyncWriteExt as _;
use zeroize::Zeroizing;

use crate::address::Endpoint;
use crate::error::{ErrorKind, RemoteError};
use crate::files::{sibling, trouble};
use crate::reply::read;
use crate::request::{Call, Method};

/// No answer of the API comes near this: past it, what answers is not the API.
const BIGGEST_ANSWER: usize = 64 * 1024 * 1024;

/// The service token of a Cloudflare Access application in front of the API.
#[derive(Clone)]
pub struct Access {
    /// `CF-Access-Client-Id`.
    pub client_id: String,
    /// `CF-Access-Client-Secret`.
    pub client_secret: Zeroizing<String>,
}

/// Everything needed to call one server.
#[derive(Clone)]
pub struct Credentials {
    /// Where it is.
    pub endpoint: Endpoint,
    /// Its API token.
    pub token: Zeroizing<String>,
    /// What Cloudflare Access in front of it asks for.
    pub access: Option<Access>,
}

impl fmt::Debug for Credentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Credentials({})", self.endpoint.as_str())
    }
}

/// Calls the API of one server.
#[derive(Debug, Clone)]
pub struct Client {
    http: reqwest::Client,
    credentials: Credentials,
}

impl Client {
    /// A client that goes out through `http`, from [`crate::Network::client`].
    #[must_use]
    pub fn new(http: reqwest::Client, credentials: Credentials) -> Self {
        Self { http, credentials }
    }

    /// Sends `call` and returns the JSON of the answer: usually `{data: …}`, or
    /// `{job_id, status}` for work that goes on at the server.
    pub async fn send(&self, call: Call) -> Result<Value, RemoteError> {
        let request = self.request(&call)?;
        let request = match (&call.body, call.method) {
            (Some(body), _) => request.json(body),
            (None, Method::Post | Method::Put | Method::Patch) => request.json(&json!({})),
            (None, Method::Get | Method::Delete) => request,
        };
        self.answer(request.timeout(call.timeout)).await
    }

    /// Asks the server how it is: what a connection is tested with. Its errors
    /// say what to do about the token or the server's version.
    pub async fn test(&self) -> Result<Value, RemoteError> {
        self.send(Call::get("/status")?).await.map_err(|mut error| {
            match error.kind {
                ErrorKind::NotFound => {
                    "This server's Cipi is too old for the app. Update it with sudo cipi self-update."
                }
                ErrorKind::Forbidden => {
                    "The server knows this token, but the token lacks the ability status-view. Create one with the command above."
                }
                ErrorKind::IpNotAllowed => {
                    "The server's API only answers to the addresses on its list. Add yours on the server with sudo cipi api ip-whitelist add <your address>."
                }
                _ => return error,
            }
            .clone_into(&mut error.message);
            error
        })
    }

    /// Saves the answer of `call` in `file`, which appears only once it is
    /// whole.
    pub async fn download(&self, call: Call, file: &Path) -> Result<u64, RemoteError> {
        let request = self.request(&call)?.timeout(call.timeout);
        let mut response = request.send().await.map_err(|e| self.failure(&e))?;
        if !response.status().is_success() {
            return Err(match self.body(response).await {
                Err(error) => error,
                Ok(_) => RemoteError::new(ErrorKind::Server, "The server sent nothing to save."),
            });
        }
        let partial = sibling(file, ".partial");
        let mut written = 0;
        let outcome = async {
            let io = |e: std::io::Error| trouble(file, &e.to_string());
            let mut out = tokio::fs::File::create(&partial).await.map_err(io)?;
            while let Some(chunk) = response.chunk().await.map_err(|e| self.failure(&e))? {
                out.write_all(&chunk).await.map_err(io)?;
                written += chunk.len() as u64;
            }
            out.sync_all().await.map_err(io)?;
            drop(out);
            tokio::fs::rename(&partial, file).await.map_err(io)
        }
        .await;
        if outcome.is_err() {
            let _ = tokio::fs::remove_file(&partial).await;
        }
        outcome.map(|()| written)
    }

    pub(crate) async fn answer(&self, request: RequestBuilder) -> Result<Value, RemoteError> {
        let response = request.send().await.map_err(|e| self.failure(&e))?;
        self.body(response).await
    }

    pub(crate) fn request(&self, call: &Call) -> Result<RequestBuilder, RemoteError> {
        let url = self.credentials.endpoint.api(&call.path, &call.query)?;
        let method = match call.method {
            Method::Get => reqwest::Method::GET,
            Method::Post => reqwest::Method::POST,
            Method::Put => reqwest::Method::PUT,
            Method::Patch => reqwest::Method::PATCH,
            Method::Delete => reqwest::Method::DELETE,
        };
        let mut request = self
            .http
            .request(method, url)
            .header("Accept", "application/json")
            .bearer_auth(self.credentials.token.as_str());
        if let Some(access) = &self.credentials.access {
            request = request
                .header("CF-Access-Client-Id", &access.client_id)
                .header("CF-Access-Client-Secret", access.client_secret.as_str());
        }
        Ok(request)
    }

    async fn body(&self, mut response: Response) -> Result<Value, RemoteError> {
        let status = response.status().as_u16();
        let header = |name| {
            let value = response.headers().get(name)?;
            value.to_str().ok().map(ToOwned::to_owned)
        };
        let (content_type, location) = (header(CONTENT_TYPE), header(LOCATION));
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| self.failure(&e))? {
            body.extend_from_slice(&chunk);
            if body.len() > BIGGEST_ANSWER {
                return Err(RemoteError::new(
                    ErrorKind::NotCipi,
                    "The server's answer is too big to be one of Cipi's API.",
                ));
            }
        }
        read(status, content_type.as_deref(), location.as_deref(), &body)
    }

    /// Why no answer came, in words that name the thing to check.
    fn failure(&self, error: &reqwest::Error) -> RemoteError {
        let host = self.credentials.endpoint.label();
        let mut reasons = Vec::new();
        let mut source = error.source();
        while let Some(cause) = source {
            reasons.push(cause.to_string());
            source = cause.source();
        }
        let why = reasons.join(": ");
        let (kind, message) = explain(&host, error.is_timeout(), &why);
        RemoteError::new(kind, message)
    }
}

fn explain(host: &str, timed_out: bool, why: &str) -> (ErrorKind, String) {
    let has = |words: &[&str]| words.iter().any(|w| why.contains(w));
    if has(&["certificate", "CertificateError", "TLS", "tls"]) {
        let reason = if has(&["expired", "Expired"]) {
            "its certificate has expired"
        } else if has(&[
            "NotValidForName",
            "not valid for name",
            "not valid for any names",
        ]) {
            "its certificate is for another name"
        } else if has(&["UnknownIssuer"]) {
            "its certificate is signed by an authority this computer does not know"
        } else {
            "it could not make a secure connection"
        };
        return (
            ErrorKind::Tls,
            format!("{host} was not trusted: {reason}. Renew the certificate on the server, then try again."),
        );
    }
    if timed_out {
        return (
            ErrorKind::Timeout,
            format!("{host} took too long to answer. It may be busy, or a firewall drops the connection."),
        );
    }
    let reason = if has(&[
        "dns error",
        "failed to lookup",
        "Name or service",
        "nodename nor servname",
    ]) {
        "This name does not lead to a server. Check the address and your connection."
    } else if has(&["refused"]) {
        "Nothing answers at this address and port. Check that the web server is running."
    } else {
        "Check the address and your connection."
    };
    (
        ErrorKind::Unreachable,
        format!("Could not reach {host}. {reason}"),
    )
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::testing::{client_to, FakeServer};

    #[tokio::test]
    async fn sends_what_the_api_expects() {
        let server = FakeServer::start(|_| (200, "{\"data\":1}".to_owned())).await;
        let client = client_to(&server.address);
        let query = json!({"range": "24h", "all": true});
        let get = Call::new(Method::Get, "/metrics", query.as_object(), None, None).unwrap();
        assert_eq!(client.send(get).await.unwrap(), json!({"data": 1}));
        let post = Call::new(
            Method::Post,
            "/apps",
            None,
            Some(json!({"name": "shop"})),
            None,
        );
        client.send(post.unwrap()).await.unwrap();
        let bare = Call::new(Method::Put, "/firewall/http2", None, None, None).unwrap();
        client.send(bare).await.unwrap();
        let delete = Call::new(
            Method::Delete,
            "/ip-whitelist",
            None,
            Some(json!({"ip": "x"})),
            None,
        );
        client.send(delete.unwrap()).await.unwrap();

        let seen = server.seen();
        assert!(seen[0].starts_with("GET /api/metrics?all=1&range=24h HTTP/1.1\r\n"));
        assert!(seen[0].contains("authorization: Bearer 1|secret\r\n"));
        assert!(seen[0].contains("accept: application/json\r\n"));
        assert!(seen[0].contains("user-agent: cipi-desktop/"));
        assert!(seen[1].starts_with("POST /api/apps "));
        assert!(seen[1].ends_with("\r\n\r\n{\"name\":\"shop\"}"));
        assert!(seen[2].starts_with("PUT /api/firewall/http2 "));
        assert!(seen[2].ends_with("\r\n\r\n{}"));
        assert!(seen[3].starts_with("DELETE /api/ip-whitelist "));
        assert!(seen[3].ends_with("{\"ip\":\"x\"}"));
    }

    #[tokio::test]
    async fn passes_the_doorman_of_cloudflare_access() {
        let server = FakeServer::start(|_| (200, "{}".to_owned())).await;
        let mut client = client_to(&server.address);
        client.credentials.access = Some(Access {
            client_id: "abc.access".to_owned(),
            client_secret: Zeroizing::new("hush".to_owned()),
        });
        client.send(Call::get("/status").unwrap()).await.unwrap();
        let seen = server.seen();
        assert!(seen[0].contains("cf-access-client-id: abc.access\r\n"));
        assert!(seen[0].contains("cf-access-client-secret: hush\r\n"));
        assert_eq!(
            format!("{:?}", client.credentials),
            format!("Credentials({})", server.address)
        );
    }

    #[tokio::test]
    async fn a_test_says_what_to_do() {
        for (status, body, says) in [
            (404, "{\"message\":\"Not found\"}", "too old"),
            (
                403,
                "{\"message\":\"Invalid ability provided.\"}",
                "status-view",
            ),
            (403, "{\"error\":\"IP not allowed\"}", "ip-whitelist add"),
            (401, "{}", "does not take this API token"),
        ] {
            let server = FakeServer::start(move |_| (status, body.to_owned())).await;
            let error = client_to(&server.address).test().await.unwrap_err();
            assert!(error.message.contains(says), "{}", error.message);
            assert_eq!(error.status, Some(status));
        }
    }

    #[tokio::test]
    async fn never_follows_a_redirect_with_the_token() {
        let server = FakeServer::start(|_| (302, String::new())).await;
        let error = client_to(&server.address)
            .send(Call::get("/status").unwrap())
            .await
            .unwrap_err();
        assert_eq!(error.kind, ErrorKind::NotCipi);
        assert_eq!(server.seen().len(), 1);
    }

    #[tokio::test]
    async fn says_when_nothing_answers_or_it_takes_too_long() {
        let error = client_to("http://127.0.0.1:1")
            .send(Call::get("/status").unwrap())
            .await
            .unwrap_err();
        assert_eq!(error.kind, ErrorKind::Unreachable);
        assert!(error.message.contains("127.0.0.1:1"), "{}", error.message);
        assert!(!error.message.contains("secret"));

        let silent = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", silent.local_addr().unwrap());
        let mut call = Call::get("/status").unwrap();
        call.timeout = std::time::Duration::from_millis(80);
        let error = client_to(&address).send(call).await.unwrap_err();
        assert_eq!(error.kind, ErrorKind::Timeout);
    }

    #[tokio::test]
    async fn refuses_a_certificate_nobody_vouches_for() {
        let address = crate::testing::self_signed().await;
        let error = client_to(&address)
            .send(Call::get("/status").unwrap())
            .await
            .unwrap_err();
        assert_eq!(error.kind, ErrorKind::Tls, "{}", error.message);
        assert!(error.message.contains("does not know"), "{}", error.message);
    }

    #[tokio::test]
    async fn saves_an_answer_only_when_it_is_whole() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("sbom.json");
        let server = FakeServer::start(|request| {
            if request.contains("/sbom") {
                (200, "{\"bom\":true}".to_owned())
            } else {
                (404, "{\"error\":\"App 'x' not found\"}".to_owned())
            }
        })
        .await;
        let client = client_to(&server.address);
        let size = client
            .download(Call::get("/apps/shop/sbom").unwrap(), &file)
            .await
            .unwrap();
        assert_eq!(size, 12);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{\"bom\":true}");

        let other = dir.path().join("other.json");
        let error = client
            .download(Call::get("/apps/x").unwrap(), &other)
            .await
            .unwrap_err();
        assert_eq!(error.message, "App 'x' not found");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn explains_failures_by_their_cause() {
        for (timed_out, why, kind, says) in [
            (
                false,
                "invalid peer certificate: Expired",
                ErrorKind::Tls,
                "expired",
            ),
            (
                false,
                "invalid peer certificate: UnknownIssuer",
                ErrorKind::Tls,
                "does not know",
            ),
            (
                false,
                "invalid peer certificate: NotValidForName",
                ErrorKind::Tls,
                "another name",
            ),
            (
                false,
                "dns error: failed to lookup address information",
                ErrorKind::Unreachable,
                "This name",
            ),
            (
                false,
                "tcp connect error: Connection refused (os error 111)",
                ErrorKind::Unreachable,
                "Nothing answers",
            ),
            (true, "operation timed out", ErrorKind::Timeout, "too long"),
            (false, "", ErrorKind::Unreachable, "Check the address"),
        ] {
            let (got, message) = explain("vps.example.com", timed_out, why);
            assert_eq!(got, kind, "{why}");
            assert!(message.contains(says), "{why}: {message}");
        }
    }
}
