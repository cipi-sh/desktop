use std::io::Read as _;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use base64::Engine as _;
use cipi_core::network::ResolvedProxy;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, LOCATION};
use reqwest::multipart::{Form, Part};
use reqwest::{ClientBuilder, Method, Response};
use serde::{Deserialize, Serialize};
use url::{Host, Url};

use crate::certificate::Certificate;
use crate::error::{explain, CheckError};

/// The most of a body that is kept, once decompressed.
pub const MAX_BODY: usize = 4 * 1024 * 1024;
/// The same, for an answer that is a file to read.
pub const MAX_LARGE: usize = 40 * 1024 * 1024;
const MAX_HOPS: usize = 10;
const TIMEOUT: Duration = Duration::from_secs(30);
/// The most a request can wait for, when it says so itself.
const LONGEST: Duration = Duration::from_secs(600);
/// The most of a file that is sent. It is read whole.
const MAX_FILE: u64 = 200 * 1024 * 1024;

/// The sites of this computer: their names have an address and a certificate
/// here even when the system was not set up for them.
#[derive(Debug, Clone, Default)]
pub struct Local {
    /// `test`, without the dot.
    pub tld: String,
    /// The certificate of the authority that signs them, in PEM.
    pub authority: Option<String>,
}

impl Local {
    fn has(&self, host: &str) -> bool {
        !self.tld.is_empty()
            && (host == self.tld
                || host
                    .strip_suffix(&self.tld)
                    .is_some_and(|rest| rest.ends_with('.')))
    }
}

/// A field of a form with files.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Field {
    /// Its name.
    pub name: String,
    /// Its text, when it is not a file.
    pub value: String,
    /// The file it sends.
    pub file: Option<PathBuf>,
}

/// A request to make.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
// Each is a switch of its own in the form of a request.
#[allow(clippy::struct_excessive_bools)]
pub struct Ask {
    /// `example.com` is `https://example.com/`.
    pub url: String,
    /// `GET` when empty.
    pub method: String,
    /// Names and values.
    pub headers: Vec<(String, String)>,
    /// Sent as it is.
    pub body: Option<String>,
    /// Go where the answer sends, as a browser does.
    pub follow: bool,
    /// Sent as `multipart/form-data`, in the place of `body`.
    pub form: Vec<Field>,
    /// Sent as it is, in the place of `body`.
    pub file: Option<PathBuf>,
    /// Take any certificate.
    pub insecure: bool,
    /// Seconds to wait for. 30 when nothing is said.
    pub timeout: Option<u64>,
    /// Bring back a body that is not text, too.
    pub binary: bool,
    /// Keep up to [`MAX_LARGE`] of the body.
    pub large: bool,
}

/// What a request carries, read once: a redirect can ask for it again.
enum Payload {
    Nothing,
    Bytes(Vec<u8>),
    Form(Vec<(String, Option<String>, Vec<u8>)>),
}

async fn file(path: &Path) -> Result<Vec<u8>, CheckError> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let trouble = |e: std::io::Error| CheckError::Invalid(format!("{name} cannot be read: {e}"));
    if tokio::fs::metadata(path).await.map_err(trouble)?.len() > MAX_FILE {
        return Err(CheckError::Invalid(format!(
            "{name} is over 200 MB. Send a smaller file."
        )));
    }
    tokio::fs::read(path).await.map_err(trouble)
}

impl Payload {
    async fn read(ask: &Ask) -> Result<Self, CheckError> {
        if let Some(path) = &ask.file {
            return Ok(Self::Bytes(file(path).await?));
        }
        if !ask.form.is_empty() {
            let mut fields = Vec::new();
            for field in &ask.form {
                fields.push(match &field.file {
                    Some(path) => {
                        let name = path.file_name().unwrap_or_default().to_string_lossy();
                        (
                            field.name.clone(),
                            Some(name.into_owned()),
                            file(path).await?,
                        )
                    }
                    None => (field.name.clone(), None, field.value.clone().into_bytes()),
                });
            }
            return Ok(Self::Form(fields));
        }
        Ok(match &ask.body {
            Some(body) if !body.is_empty() => Self::Bytes(body.clone().into_bytes()),
            _ => Self::Nothing,
        })
    }

    fn on(&self, request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        match self {
            Self::Nothing => request,
            Self::Bytes(bytes) => request.body(bytes.clone()),
            Self::Form(fields) => request.multipart(fields.iter().fold(
                Form::new(),
                |form, (name, file, bytes)| {
                    let part = Part::bytes(bytes.clone());
                    form.part(
                        name.clone(),
                        match file {
                            Some(file) => part.file_name(file.clone()),
                            None => part,
                        },
                    )
                },
            )),
        }
    }
}

/// A redirect that was followed, or the one the answer is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Hop {
    /// The address that answered.
    pub url: String,
    /// Its status.
    pub status: u16,
    /// Where it sends.
    pub to: String,
}

/// Milliseconds: to the first byte of the last answer, and to the end of it
/// with every redirect before.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Timing {
    /// To the first byte.
    pub first_byte: u64,
    /// To the end.
    pub total: u64,
}

/// An answer, as it came.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Exchange {
    /// The address that answered in the end.
    pub url: String,
    /// The redirects before it, in order.
    pub hops: Vec<Hop>,
    /// The status of the last answer.
    pub status: u16,
    /// The reason that goes with the status, such as `Not Found`.
    pub reason: String,
    /// `HTTP/1.1`, `HTTP/2.0`.
    pub version: String,
    /// In order, and as many times as each one came.
    pub headers: Vec<(String, String)>,
    /// Empty when it is not text.
    pub body: String,
    /// Whether the body is text.
    pub text: bool,
    /// The body in Base64, when it is not text and was asked for.
    pub binary: Option<String>,
    /// The bytes of the body that came over the wire.
    pub transferred: u64,
    /// The bytes of the body once decompressed.
    pub size: u64,
    /// The body was longer than [`MAX_BODY`].
    pub cut: bool,
    /// How long it took.
    pub timing: Timing,
    /// The certificate of the last address, when it is HTTPS.
    pub certificate: Option<Certificate>,
}

/// A client that goes out as the app does, but for the sites of this computer:
/// those are reached here, without a proxy.
pub(crate) fn client(
    proxy: &ResolvedProxy,
    local: Option<&Local>,
    timeout: Duration,
    more: impl FnOnce(ClientBuilder) -> ClientBuilder,
) -> Result<reqwest::Client, CheckError> {
    let trouble = |e: reqwest::Error| CheckError::Local(format!("The network cannot be used: {e}"));
    let mut proxy = proxy.clone();
    let mut builder = reqwest::Client::builder().timeout(timeout).tls_info(true);
    if let Some(local) = local.filter(|l| !l.tld.is_empty()) {
        proxy.bypass.push(format!(".{}", local.tld));
        let authority = local.authority.as_deref().unwrap_or_default();
        if let Ok(known) = reqwest::Certificate::from_pem(authority.as_bytes()) {
            builder = builder.add_root_certificate(known);
        }
    }
    let builder = cipi_remote::through(builder, &proxy).map_err(trouble)?;
    more(builder).build().map_err(trouble)
}

/// An address as people write it: without a scheme it is HTTPS.
pub(crate) fn address(typed: &str) -> Result<Url, CheckError> {
    let typed = typed.trim();
    let whole = if typed.contains("://") {
        typed.to_owned()
    } else {
        format!("https://{typed}")
    };
    Url::parse(&whole)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.host().is_some())
        .ok_or_else(|| CheckError::Invalid("This is not the address of a page.".to_owned()))
}

/// The names of `local` get the address of this computer: port 0 leaves the
/// port the URL has.
fn here(url: &Url, local: Option<&Local>) -> Option<(String, SocketAddr)> {
    match url.host()? {
        Host::Domain(name) if local.is_some_and(|l| l.has(name)) => Some((
            name.to_owned(),
            SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0),
        )),
        _ => None,
    }
}

fn headers(given: &[(String, String)]) -> Result<HeaderMap, CheckError> {
    let mut map = HeaderMap::new();
    for (name, value) in given {
        let name = HeaderName::from_bytes(name.trim().as_bytes())
            .map_err(|_| CheckError::Invalid(format!("\"{name}\" is not the name of a header.")))?;
        let value = HeaderValue::from_str(value.trim()).map_err(|_| {
            CheckError::Invalid(format!(
                "The value of {name} has characters it cannot have."
            ))
        })?;
        map.append(name, value);
    }
    Ok(map)
}

/// After a redirect a browser asks with GET, except where the status says to
/// ask the same again.
fn next_method(method: &Method, status: u16) -> Method {
    match status {
        303 if *method != Method::HEAD => Method::GET,
        301 | 302 if *method == Method::POST => Method::GET,
        _ => method.clone(),
    }
}

/// Makes a request and brings back all there is to know of the answer.
pub async fn ask(
    ask: &Ask,
    proxy: &ResolvedProxy,
    local: Option<&Local>,
) -> Result<Exchange, CheckError> {
    let mut url = address(&ask.url)?;
    let mut method = match ask.method.trim() {
        "" => Method::GET,
        m => Method::from_bytes(m.to_uppercase().as_bytes())
            .map_err(|_| CheckError::Invalid(format!("\"{m}\" is not a method.")))?,
    };
    let mut given = headers(&ask.headers)?;
    if !given.contains_key("accept-encoding") {
        given.insert("accept-encoding", HeaderValue::from_static("gzip"));
    }
    if !given.contains_key("accept") {
        given.insert("accept", HeaderValue::from_static("*/*"));
    }
    let mut payload = Payload::read(ask).await?;
    if matches!(payload, Payload::Form(_)) {
        // It says where a field ends, and only who writes the form knows that.
        given.remove("content-type");
    }
    let timeout = ask
        .timeout
        .map_or(TIMEOUT, |s| Duration::from_secs(s.max(1)).min(LONGEST));
    let room = if ask.large { MAX_LARGE } else { MAX_BODY };
    let started = Instant::now();
    let mut hops = Vec::new();
    loop {
        let host = url.host_str().unwrap_or_default().to_owned();
        let client = client(proxy, local, timeout, |builder| {
            let builder = builder.danger_accept_invalid_certs(ask.insecure);
            match here(&url, local) {
                Some((name, at)) => builder.resolve(&name, at),
                None => builder,
            }
        })?;
        let request = payload.on(client
            .request(method.clone(), url.clone())
            .headers(given.clone()));
        let sent = Instant::now();
        let reply = request.send().await.map_err(|e| explain(&e, &host))?;
        let first_byte = millis(sent);
        let status = reply.status().as_u16();
        let to = matches!(status, 301 | 302 | 303 | 307 | 308)
            .then(|| reply.headers().get(LOCATION)?.to_str().ok())
            .flatten()
            .and_then(|to| url.join(to).ok());
        if let Some(to) = to {
            hops.push(Hop {
                url: url.to_string(),
                status,
                to: to.to_string(),
            });
            if ask.follow && matches!(to.scheme(), "http" | "https") {
                if hops.len() > MAX_HOPS {
                    return Err(CheckError::Unreachable(format!(
                        "{host} redirects without an end."
                    )));
                }
                let next = next_method(&method, status);
                if next != method {
                    payload = Payload::Nothing;
                }
                method = next;
                // What was meant for one host does not go to another.
                if to.host() != url.host() {
                    given.remove("authorization");
                    given.remove("cookie");
                }
                url = to;
                continue;
            }
        }
        let mut exchange = read(reply, url, hops, first_byte, started, (&host, room)).await?;
        if !ask.binary {
            exchange.binary = None;
        }
        return Ok(exchange);
    }
}

fn millis(since: Instant) -> u64 {
    u64::try_from(since.elapsed().as_millis()).unwrap_or(u64::MAX)
}

async fn read(
    mut reply: Response,
    url: Url,
    hops: Vec<Hop>,
    first_byte: u64,
    started: Instant,
    (host, room): (&str, usize),
) -> Result<Exchange, CheckError> {
    let certificate = reply
        .extensions()
        .get::<reqwest::tls::TlsInfo>()
        .and_then(|tls| tls.peer_certificate())
        .and_then(Certificate::read);
    let headers: Vec<(String, String)> = reply
        .headers()
        .iter()
        .map(|(name, value)| {
            (
                name.as_str().to_owned(),
                String::from_utf8_lossy(value.as_bytes()).into_owned(),
            )
        })
        .collect();
    let status = reply.status();
    let version = format!("{:?}", reply.version());
    let mut raw = Vec::new();
    let mut cut = false;
    while let Some(chunk) = reply.chunk().await.map_err(|e| explain(&e, host))? {
        raw.extend_from_slice(&chunk);
        if raw.len() > room {
            cut = true;
            break;
        }
    }
    let total = millis(started);
    let transferred = raw.len() as u64;
    let packed = headers
        .iter()
        .any(|(name, value)| name == "content-encoding" && value.eq_ignore_ascii_case("gzip"));
    let whole = if packed {
        unpack(&raw, room, &mut cut)
    } else {
        raw
    };
    let size = whole.len() as u64;
    let text = is_text(&headers, &whole);
    Ok(Exchange {
        url: url.to_string(),
        hops,
        status: status.as_u16(),
        reason: status.canonical_reason().unwrap_or_default().to_owned(),
        version,
        headers,
        body: if text {
            String::from_utf8_lossy(&whole).into_owned()
        } else {
            String::new()
        },
        text,
        binary: (!text && !whole.is_empty())
            .then(|| base64::engine::general_purpose::STANDARD.encode(&whole)),
        transferred,
        size,
        cut,
        timing: Timing { first_byte, total },
        certificate,
    })
}

/// Decompresses as much as there is room for: a small answer can hold a very
/// large one.
fn unpack(raw: &[u8], room: usize, cut: &mut bool) -> Vec<u8> {
    let mut out = Vec::new();
    let read = flate2::read::MultiGzDecoder::new(raw)
        .take(room as u64 + 1)
        .read_to_end(&mut out);
    if read.is_err() && !*cut {
        *cut = true;
    }
    if out.len() > room {
        out.truncate(room);
        *cut = true;
    }
    out
}

fn is_text(headers: &[(String, String)], body: &[u8]) -> bool {
    let kind = headers
        .iter()
        .find(|(name, _)| name == "content-type")
        .map(|(_, value)| value.to_lowercase())
        .unwrap_or_default();
    if ["image/", "audio/", "video/", "font/"]
        .iter()
        .any(|k| kind.starts_with(k))
        && !kind.contains("svg")
    {
        return false;
    }
    !body.iter().take(1024).any(|b| *b == 0)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::testing::{gzip, PlainServer, SecureServer};

    fn get(url: &str) -> Ask {
        Ask {
            url: url.to_owned(),
            follow: true,
            ..Ask::default()
        }
    }

    #[test]
    fn an_address_without_a_scheme_is_https() {
        assert_eq!(
            address(" example.com/a ").unwrap().as_str(),
            "https://example.com/a"
        );
        assert_eq!(
            address("http://shop.test:8080").unwrap().as_str(),
            "http://shop.test:8080/"
        );
        for wrong in ["", "ftp://example.com", "https://", "a b"] {
            assert_eq!(address(wrong).unwrap_err().code(), "invalid", "{wrong}");
        }
    }

    #[test]
    fn only_the_names_of_the_sites_are_here() {
        let local = Local {
            tld: "test".to_owned(),
            authority: None,
        };
        let at = |url: &str| here(&Url::parse(url).unwrap(), Some(&local)).is_some();
        assert!(at("https://shop.test/"));
        assert!(at("https://a.shop.test:8443/"));
        assert!(!at("https://latest/"));
        assert!(!at("https://contest/"));
        assert!(!at("https://shop.test.example.com/"));
        assert!(!at("http://127.0.0.1/"));
        assert!(here(&Url::parse("https://shop.test/").unwrap(), None).is_none());
    }

    #[tokio::test]
    async fn follows_redirects_and_says_which() {
        let server = PlainServer::start(|request| {
            if request.starts_with("POST /old") {
                "HTTP/1.1 302 Found\r\nLocation: /new\r\nContent-Length: 0\r\n\r\n".into()
            } else {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nSet-Cookie: a=1\r\nSet-Cookie: b=2\r\nContent-Length: 2\r\n\r\n{}",
                    if request.starts_with("GET /new") { "ok" } else { "no" }
                )
                .into()
            }
        })
        .await;
        let found = ask(
            &Ask {
                method: "post".to_owned(),
                body: Some("a=1".to_owned()),
                headers: vec![("X-Mine".to_owned(), "yes".to_owned())],
                ..get(&format!("{}/old", server.address))
            },
            &ResolvedProxy::off(),
            None,
        )
        .await
        .unwrap();
        assert_eq!((found.status, found.body.as_str()), (200, "ok"));
        assert_eq!(found.hops.len(), 1);
        assert_eq!(found.hops[0].status, 302);
        assert!(found.hops[0].to.ends_with("/new"));
        let cookies = found.headers.iter().filter(|(n, _)| n == "set-cookie");
        assert_eq!(cookies.count(), 2);
        let seen = server.seen();
        assert!(seen[0].to_lowercase().contains("x-mine: yes"));
        assert!(seen[0].ends_with("a=1"));
        assert!(!seen[1].contains("a=1"));

        let stayed = ask(
            &Ask {
                follow: false,
                method: "POST".to_owned(),
                ..get(&format!("{}/old", server.address))
            },
            &ResolvedProxy::off(),
            None,
        )
        .await
        .unwrap();
        assert_eq!((stayed.status, stayed.hops.len()), (302, 1));
    }

    #[tokio::test]
    async fn gives_up_on_a_loop() {
        let server = PlainServer::start(|_| {
            "HTTP/1.1 301 X\r\nLocation: /\r\nContent-Length: 0\r\n\r\n".into()
        })
        .await;
        let error = ask(&get(&server.address), &ResolvedProxy::off(), None)
            .await
            .unwrap_err();
        assert!(error.to_string().contains("without an end"));
    }

    #[tokio::test]
    async fn a_secret_for_one_host_does_not_go_to_another() {
        let other =
            PlainServer::start(|_| "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n".into()).await;
        let to = other.address.replace("127.0.0.1", "localhost");
        let first = PlainServer::start(move |_| {
            format!("HTTP/1.1 307 X\r\nLocation: {to}/\r\nContent-Length: 0\r\n\r\n").into()
        })
        .await;
        ask(
            &Ask {
                headers: vec![
                    ("Authorization".to_owned(), "Bearer secret".to_owned()),
                    ("Accept".to_owned(), "text/html".to_owned()),
                ],
                ..get(&first.address)
            },
            &ResolvedProxy::off(),
            None,
        )
        .await
        .unwrap();
        assert!(first.seen()[0].contains("Bearer secret"));
        assert!(!other.seen()[0].contains("secret"));
        assert!(other.seen()[0].contains("text/html"));
    }

    #[tokio::test]
    async fn unpacks_and_counts_both_sizes() {
        let page = "<p>hello</p>".repeat(500);
        let packed = gzip(page.as_bytes());
        let sent = packed.clone();
        let server = PlainServer::start(move |_| {
            let mut out = format!(
                "HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: {}\r\n\r\n",
                sent.len()
            )
            .into_bytes();
            out.extend_from_slice(&sent);
            out
        })
        .await;
        let found = ask(&get(&server.address), &ResolvedProxy::off(), None)
            .await
            .unwrap();
        assert_eq!(found.body, page);
        assert_eq!(found.size, page.len() as u64);
        assert_eq!(found.transferred, packed.len() as u64);
        assert!(!found.cut);
    }

    #[test]
    fn a_small_answer_cannot_fill_the_memory() {
        let mut cut = false;
        let out = unpack(&gzip(&vec![b'a'; MAX_BODY + 10]), MAX_BODY, &mut cut);
        assert_eq!(out.len(), MAX_BODY);
        assert!(cut);
    }

    #[test]
    fn a_picture_is_not_text() {
        let kind = |k: &str| vec![("content-type".to_owned(), k.to_owned())];
        assert!(!is_text(&kind("image/png"), b"abc"));
        assert!(is_text(&kind("image/svg+xml"), b"<svg/>"));
        assert!(!is_text(&kind("application/octet-stream"), b"a\0b"));
        assert!(is_text(&[], b"plain"));
    }

    #[tokio::test]
    async fn a_local_site_needs_neither_dns_nor_a_trusted_authority() {
        let server = SecureServer::start(&["shop.test"]).await;
        let url = format!("https://shop.test:{}/", server.port);
        let local = Local {
            tld: "test".to_owned(),
            authority: Some(server.pem.clone()),
        };
        let found = ask(&get(&url), &ResolvedProxy::off(), Some(&local))
            .await
            .unwrap();
        assert_eq!(found.status, 200);
        assert_eq!(found.certificate.unwrap().names, ["shop.test"]);

        let unknown = Local {
            authority: None,
            ..local
        };
        let error = ask(&get(&url), &ResolvedProxy::off(), Some(&unknown))
            .await
            .unwrap_err();
        assert_eq!(error.code(), "certificate", "{error}");
    }

    #[tokio::test]
    async fn a_form_carries_files_and_says_where_they_end() {
        let server =
            PlainServer::start(|_| "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n".into()).await;
        let folder = tempfile::tempdir().unwrap();
        let picture = folder.path().join("a b.txt");
        std::fs::write(&picture, "inside").unwrap();
        let form = vec![
            Field {
                name: "title".to_owned(),
                value: "Hello".to_owned(),
                file: None,
            },
            Field {
                name: "picture".to_owned(),
                file: Some(picture),
                ..Field::default()
            },
        ];
        let sent = Ask {
            method: "POST".to_owned(),
            headers: vec![("Content-Type".to_owned(), "multipart/form-data".to_owned())],
            form,
            ..get(&server.address)
        };
        ask(&sent, &ResolvedProxy::off(), None).await.unwrap();
        let seen = server.seen().concat();
        assert!(seen.contains("multipart/form-data; boundary="), "{seen}");
        assert!(seen.contains("filename=\"a b.txt\""), "{seen}");
        assert!(seen.contains("Hello"), "{seen}");

        let gone = Ask {
            method: "PUT".to_owned(),
            file: Some(folder.path().join("none.bin")),
            ..get(&server.address)
        };
        let error = ask(&gone, &ResolvedProxy::off(), None).await.unwrap_err();
        assert!(error.to_string().starts_with("none.bin cannot be read"));
    }

    #[tokio::test]
    async fn a_picture_comes_back_only_when_asked_for() {
        let server = PlainServer::start(|_| {
            b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 3\r\n\r\n\x00\x01\x02"
                .to_vec()
        })
        .await;
        let plain = get(&server.address);
        let without = ask(&plain, &ResolvedProxy::off(), None).await.unwrap();
        assert!(without.binary.is_none() && !without.text);
        let with = Ask {
            binary: true,
            ..plain
        };
        let with = ask(&with, &ResolvedProxy::off(), None).await.unwrap();
        assert_eq!(with.binary.as_deref(), Some("AAEC"));
    }
}
