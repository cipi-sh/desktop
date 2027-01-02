//! Signs in to a server the way MCP says: OAuth 2.1 in the browser of the
//! user, with PKCE, and an app that registers itself.
//!
//! Every assistant can do this on its own, each with its own sign-in. Cipi
//! does it once and gives what it gets to all of them.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use rand::RngCore;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use url::Url;

use crate::model::is_near;
use crate::talk::{short_text, Trouble};

/// Where a server sends its users to sign in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Desk {
    authorize: Url,
    token: Url,
    register: Option<Url>,
    issuer: String,
    /// What the access is for.
    resource: String,
    scope: Option<String>,
}

/// What a sign-in leaves. It is a secret, whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pass {
    access: String,
    #[serde(default)]
    refresh: Option<String>,
    /// When the access ends, in seconds since 1970.
    #[serde(default)]
    ends: Option<u64>,
    token_url: String,
    client_id: String,
    #[serde(default)]
    client_secret: Option<String>,
    resource: String,
}

impl Pass {
    /// What goes in the `Authorization` header.
    pub fn header(&self) -> String {
        format!("Bearer {}", self.access)
    }

    /// Whether it ends within `margin`.
    pub fn ends_within(&self, margin: Duration) -> bool {
        self.ends
            .is_some_and(|at| at <= now().saturating_add(margin.as_secs()))
    }

    /// Whether it can be made to last longer without the user.
    pub fn renews(&self) -> bool {
        self.refresh.is_some()
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/// An address a server gives for its sign-in: encrypted, or on this computer
/// like the server itself.
fn safe(url: &str, near: bool) -> Result<Url, Trouble> {
    Url::parse(url)
        .ok()
        .filter(|u| u.host().is_some())
        .filter(|u| u.scheme() == "https" || (u.scheme() == "http" && near && is_near(u)))
        .ok_or_else(|| Trouble::because("Its sign-in goes through an address that is not safe."))
}

/// A word of `WWW-Authenticate: Bearer name="value"`.
fn said(challenge: &str, name: &str) -> Option<String> {
    let at = challenge.find(&format!("{name}="))?;
    let rest = challenge.get(at + name.len() + 1..)?;
    let value = match rest.strip_prefix('"') {
        Some(quoted) => quoted.split('"').next()?,
        None => rest.split([',', ' ']).next()?,
    };
    (!value.is_empty()).then(|| value.to_owned())
}

async fn document(client: &Client, url: &Url) -> Option<Value> {
    let answer = client
        .get(url.clone())
        .header("Accept", "application/json")
        .send()
        .await
        .ok()?;
    if !answer.status().is_success() {
        return None;
    }
    serde_json::from_str(&short_text(answer).await).ok()
}

/// `/.well-known/name` before the path of `of`, where such documents are.
fn well_known(of: &Url, name: &str, with_path: bool) -> Url {
    let mut url = of.clone();
    let path = of.path().trim_end_matches('/');
    url.set_path(&format!(
        "/.well-known/{name}{}",
        if with_path { path } else { "" }
    ));
    url.set_query(None);
    url.set_fragment(None);
    url
}

/// Finds where to sign in to the server at `url`. `challenge` is what it said
/// when it refused.
pub async fn find(client: &Client, url: &str, challenge: Option<&str>) -> Result<Desk, Trouble> {
    let server = Url::parse(url).map_err(|_| Trouble::because("This is not an address."))?;
    let near = is_near(&server);
    let challenge = challenge.unwrap_or_default();
    let mut places = Vec::new();
    if let Some(given) = said(challenge, "resource_metadata") {
        places.push(safe(&given, near)?);
    }
    places.push(well_known(&server, "oauth-protected-resource", true));
    places.push(well_known(&server, "oauth-protected-resource", false));
    let mut resource = None;
    for place in &places {
        resource = document(client, place).await;
        if resource.is_some() {
            break;
        }
    }
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).map(str::to_owned);
    // It may only speak for itself: a pass asked for another server would be
    // good there.
    let named = resource.as_ref().and_then(|r| text(r, "resource"));
    if let Some(named) = &named {
        let same = Url::parse(named).is_ok_and(|n| {
            n.origin() == server.origin()
                && server.path().starts_with(n.path().trim_end_matches('/'))
        });
        if !same {
            return Err(Trouble::because(
                "Its sign-in is for another address than this one.",
            ));
        }
    }
    let issuer = resource
        .as_ref()
        .and_then(|r| {
            r.pointer("/authorization_servers/0")?
                .as_str()
                .map(str::to_owned)
        })
        .unwrap_or_else(|| server.origin().ascii_serialization());
    let at = safe(&issuer, near)?;
    let mut about = None;
    for place in [
        well_known(&at, "oauth-authorization-server", true),
        well_known(&at, "openid-configuration", true),
        {
            let mut url = at.clone();
            url.set_path(&format!(
                "{}/.well-known/openid-configuration",
                at.path().trim_end_matches('/')
            ));
            url
        },
    ] {
        about = document(client, &place).await;
        if about.is_some() {
            break;
        }
    }
    let Some(about) = about else {
        return Err(Trouble::Refused(
            "It does not say where to sign in. Make a token on its site, and give it here."
                .to_owned(),
        ));
    };
    let sure = about
        .get("code_challenge_methods_supported")
        .and_then(Value::as_array)
        .is_none_or(|all| all.iter().any(|m| m == "S256"));
    if !sure {
        return Err(Trouble::because(
            "Its sign-in does not protect the answer it sends back (PKCE), so Cipi does not use it.",
        ));
    }
    let needed = |key: &str| -> Result<Url, Trouble> {
        let given = text(&about, key)
            .ok_or_else(|| Trouble::because("What it says of its sign-in is not complete."))?;
        safe(&given, near)
    };
    let list = |v: Option<&Value>| -> Option<String> {
        let all: Vec<&str> = v?.as_array()?.iter().filter_map(Value::as_str).collect();
        (!all.is_empty()).then(|| all.join(" "))
    };
    Ok(Desk {
        authorize: needed("authorization_endpoint")?,
        token: needed("token_endpoint")?,
        register: text(&about, "registration_endpoint")
            .map(|r| safe(&r, near))
            .transpose()?,
        issuer: text(&about, "issuer").unwrap_or(issuer),
        resource: named.unwrap_or_else(|| url.to_owned()),
        scope: said(challenge, "scope")
            .or_else(|| list(resource.as_ref().and_then(|r| r.get("scopes_supported")))),
    })
}

/// A sign-in that has begun: the page to open, and the door the answer comes
/// back to.
pub struct Visit {
    /// What the browser opens.
    pub page: String,
    door: TcpListener,
    desk: Desk,
    state: String,
    verifier: String,
    back: String,
    client_id: String,
    client_secret: Option<String>,
}

fn random(bytes: usize) -> String {
    let mut all = vec![0_u8; bytes];
    rand::thread_rng().fill_bytes(&mut all);
    URL_SAFE_NO_PAD.encode(all)
}

/// Makes Cipi known to the server and prepares the page where the user says
/// yes.
pub async fn begin(client: &Client, desk: Desk) -> Result<Visit, Trouble> {
    let door = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|e| Trouble::because(format!("This computer cannot wait for the answer: {e}")))?;
    let port = door
        .local_addr()
        .map_err(|e| Trouble::because(e.to_string()))?
        .port();
    let back = format!("http://127.0.0.1:{port}/callback");
    let Some(register) = desk.register.clone() else {
        return Err(Trouble::Refused(
            "It only lets in programs it knows. Make a token on its site, and give it here."
                .to_owned(),
        ));
    };
    let mut wanted = json!({
        "client_name": "Cipi Desktop",
        "client_uri": "https://desktop.cipi.sh",
        "redirect_uris": [back],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    });
    if let (Some(scope), Some(all)) = (&desk.scope, wanted.as_object_mut()) {
        all.insert("scope".to_owned(), scope.as_str().into());
    }
    let answer = client
        .post(register)
        .json(&wanted)
        .send()
        .await
        .map_err(|e| unreachable_desk(&e, &desk))?;
    let status = answer.status();
    let body: Value = serde_json::from_str(&short_text(answer).await).unwrap_or_default();
    let text = |key: &str| body.get(key).and_then(Value::as_str).map(str::to_owned);
    let Some(client_id) = text("client_id").filter(|_| status.is_success()) else {
        return Err(Trouble::Refused(format!(
            "It did not let Cipi register ({}). Make a token on its site, and give it here.",
            text("error_description")
                .or_else(|| text("error"))
                .unwrap_or_else(|| status.to_string())
        )));
    };
    let (state, verifier) = (random(24), random(48));
    let mut page = desk.authorize.clone();
    {
        let mut query = page.query_pairs_mut();
        query
            .append_pair("response_type", "code")
            .append_pair("client_id", &client_id)
            .append_pair("redirect_uri", &back)
            .append_pair("state", &state)
            .append_pair(
                "code_challenge",
                &URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
            )
            .append_pair("code_challenge_method", "S256")
            .append_pair("resource", &desk.resource);
        if let Some(scope) = &desk.scope {
            query.append_pair("scope", scope);
        }
    }
    Ok(Visit {
        page: page.to_string(),
        door,
        desk,
        state,
        verifier,
        back,
        client_id,
        client_secret: text("client_secret").filter(|s| !s.is_empty()),
    })
}

fn unreachable_desk(error: &reqwest::Error, desk: &Desk) -> Trouble {
    let host = desk.token.host_str().unwrap_or_default();
    Trouble::because(cipi_checks::explain(error, host).to_string())
}

impl Visit {
    /// Waits for the user to come back from the browser, and takes the pass.
    pub async fn finish(self, client: &Client, patience: Duration) -> Result<Pass, Trouble> {
        let code = tokio::time::timeout(patience, self.code())
            .await
            .map_err(|_| Trouble::because("The sign-in was not finished in the browser."))??;
        let form = [
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", &self.back),
            ("code_verifier", &self.verifier),
            ("resource", &self.desk.resource),
        ];
        let bare = Pass {
            access: String::new(),
            refresh: None,
            ends: None,
            token_url: self.desk.token.to_string(),
            client_id: self.client_id.clone(),
            client_secret: self.client_secret.clone(),
            resource: self.desk.resource.clone(),
        };
        take(client, &bare, &form).await
    }

    async fn code(&self) -> Result<String, Trouble> {
        loop {
            let (mut guest, _) = self
                .door
                .accept()
                .await
                .map_err(|e| Trouble::because(e.to_string()))?;
            let Some(asked) = first_line(&mut guest).await else {
                continue;
            };
            let Some(url) = asked
                .strip_prefix("GET ")
                .and_then(|l| l.split(' ').next())
                .filter(|p| p.starts_with("/callback"))
                .and_then(|p| Url::parse(&format!("http://127.0.0.1{p}")).ok())
            else {
                answer(&mut guest, 404, "Nothing here", "").await;
                continue;
            };
            let given = |name: &str| {
                url.query_pairs()
                    .find(|(k, _)| k == name)
                    .map(|(_, v)| v.into_owned())
            };
            // Anything on this computer can knock: only the answer to this
            // question counts.
            if given("state").as_deref() != Some(&self.state) {
                answer(
                    &mut guest,
                    400,
                    "This is not the answer Cipi waits for",
                    "Go back to Cipi and sign in again.",
                )
                .await;
                continue;
            }
            if given("iss")
                .is_some_and(|i| i.trim_end_matches('/') != self.desk.issuer.trim_end_matches('/'))
            {
                answer(
                    &mut guest,
                    400,
                    "This answer comes from somewhere else",
                    "Go back to Cipi and sign in again.",
                )
                .await;
                return Err(Trouble::because(
                    "The answer did not come from who was asked.",
                ));
            }
            if let Some(code) = given("code") {
                answer(
                    &mut guest,
                    200,
                    "You are signed in",
                    "You can close this page and go back to Cipi.",
                )
                .await;
                return Ok(code);
            }
            let why = given("error_description")
                .or_else(|| given("error"))
                .unwrap_or_else(|| "no reason given".to_owned());
            answer(
                &mut guest,
                200,
                "You are not signed in",
                "You can close this page and go back to Cipi.",
            )
            .await;
            return Err(Trouble::Refused(if why == "access_denied" {
                "You said no in the browser.".to_owned()
            } else {
                format!("It did not sign you in: {why}")
            }));
        }
    }
}

async fn first_line(guest: &mut TcpStream) -> Option<String> {
    let mut buffer = vec![0_u8; 16 * 1024];
    let mut length = 0;
    let read = async {
        while let Some(room) = buffer.get_mut(length..).filter(|r| !r.is_empty()) {
            let count = guest.read(room).await.ok()?;
            length += count;
            let so_far = buffer.get(..length)?;
            if count == 0 || so_far.windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        let text = String::from_utf8_lossy(buffer.get(..length)?);
        text.lines().next().map(str::to_owned)
    };
    tokio::time::timeout(Duration::from_secs(5), read)
        .await
        .ok()?
}

async fn answer(guest: &mut TcpStream, status: u16, title: &str, text: &str) {
    let page = format!(
        "<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width'><meta name=color-scheme content='light dark'><title>{title}</title><style>body{{margin:0;min-height:100vh;display:grid;place-content:center;font:16px/1.5 system-ui,sans-serif;background:#F2F4F1;color:#14201A;text-align:center}}b{{display:block;width:44px;height:44px;margin:0 auto 20px;background:#84CC16}}h1{{font-size:26px;margin:0 0 6px}}p{{margin:0;opacity:.7}}@media(prefers-color-scheme:dark){{body{{background:#0E1512;color:#E6EDE7}}}}</style><b></b><h1>{title}</h1><p>{text}</p></html>"
    );
    let head = format!(
        "HTTP/1.1 {status} OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nConnection: close\r\n\r\n",
        page.len()
    );
    let _ = guest.write_all(head.as_bytes()).await;
    let _ = guest.write_all(page.as_bytes()).await;
    let _ = guest.shutdown().await;
}

/// Makes `pass` last longer.
pub async fn renew(client: &Client, pass: &Pass) -> Result<Pass, Trouble> {
    let Some(refresh) = &pass.refresh else {
        return Err(Trouble::SignIn(None));
    };
    take(
        client,
        pass,
        &[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh),
            ("resource", &pass.resource),
        ],
    )
    .await
}

async fn take(client: &Client, from: &Pass, form: &[(&str, &str)]) -> Result<Pass, Trouble> {
    let mut form: Vec<(&str, &str)> = form.to_vec();
    form.push(("client_id", &from.client_id));
    if let Some(secret) = &from.client_secret {
        form.push(("client_secret", secret));
    }
    let answer = client
        .post(&from.token_url)
        .header("Accept", "application/json")
        .form(&form)
        .send()
        .await
        .map_err(|e| {
            let host = Url::parse(&from.token_url).ok();
            let host = host.as_ref().and_then(Url::host_str).unwrap_or_default();
            Trouble::because(cipi_checks::explain(&e, host).to_string())
        })?;
    let status = answer.status();
    let body: Value = serde_json::from_str(&short_text(answer).await).unwrap_or_default();
    let text = |key: &str| {
        body.get(key)
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
            .map(str::to_owned)
    };
    let Some(access) = text("access_token").filter(|_| status.is_success()) else {
        return Err(if text("error").as_deref() == Some("invalid_grant") {
            Trouble::SignIn(None)
        } else if status.is_client_error() {
            Trouble::Refused(format!(
                "It did not sign you in: {}",
                text("error_description")
                    .or_else(|| text("error"))
                    .unwrap_or_else(|| status.to_string())
            ))
        } else {
            Trouble::because(format!("Its sign-in answered {status}."))
        });
    };
    Ok(Pass {
        access,
        // One that is not given anew is still good.
        refresh: text("refresh_token").or_else(|| from.refresh.clone()),
        ends: body
            .get("expires_in")
            .and_then(|v| v.as_u64().or_else(|| v.as_str()?.parse().ok()))
            .map(|s| now().saturating_add(s)),
        ..from.clone()
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::testing::{reply, Server};

    const JSON: &str = "Content-Type: application/json\r\n";
    const SOON: Duration = Duration::from_secs(5);

    fn client() -> Client {
        Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap()
    }

    /// A server with everything a sign-in needs, as `change` leaves it.
    async fn desk(change: fn(String) -> String) -> Server {
        Server::start(move |request| {
            let host = request.to_lowercase().lines().find_map(|l| l.strip_prefix("host: ").map(str::to_owned)).unwrap();
            let base = format!("http://{host}");
            let path = request.split(' ').nth(1).unwrap_or_default();
            match path {
                "/.well-known/oauth-protected-resource/mcp" => reply(200, JSON, &change(format!(
                    r#"{{"resource":"{base}/mcp","authorization_servers":["{base}/auth"],"scopes_supported":["read","write"]}}"#))),
                "/.well-known/oauth-authorization-server/auth" => reply(200, JSON, &change(format!(
                    r#"{{"issuer":"{base}/auth","authorization_endpoint":"{base}/authorize","token_endpoint":"{base}/token","registration_endpoint":"{base}/register","code_challenge_methods_supported":["S256"]}}"#))),
                "/register" => reply(201, JSON, r#"{"client_id":"c1"}"#),
                "/token" if request.contains("grant_type=refresh_token") && request.contains("refresh_token=gone") => {
                    reply(400, JSON, r#"{"error":"invalid_grant"}"#)
                }
                "/token" if request.contains("grant_type=refresh_token") => {
                    reply(200, JSON, r#"{"access_token":"a2","expires_in":3600}"#)
                }
                "/token" => reply(200, JSON, r#"{"access_token":"a1","refresh_token":"r1","expires_in":30,"token_type":"Bearer"}"#),
                _ => reply(404, "", ""),
            }
        })
        .await
    }

    async fn knock(back: &str, query: &str) -> u16 {
        client()
            .get(format!("{back}?{query}"))
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    }

    #[tokio::test]
    async fn signs_in_and_stays_in() {
        let server = desk(|t| t).await;
        let url = format!("{}/mcp", server.address);
        let client = client();
        let found = find(&client, &url, None).await.unwrap();
        let visit = begin(&client, found).await.unwrap();
        let page = Url::parse(&visit.page).unwrap();
        let asked = |name: &str| {
            page.query_pairs()
                .find(|(k, _)| k == name)
                .unwrap()
                .1
                .into_owned()
        };
        assert_eq!(
            (asked("client_id"), asked("scope")),
            ("c1".to_owned(), "read write".to_owned())
        );
        assert_eq!(
            (asked("resource"), asked("code_challenge_method")),
            (url, "S256".to_owned())
        );
        let (back, state) = (asked("redirect_uri"), asked("state"));
        let waiting = tokio::spawn({
            let client = client.clone();
            async move { visit.finish(&client, SOON).await }
        });
        // What anybody else says is not taken.
        assert_eq!(knock(&back, "code=evil&state=guess").await, 400);
        assert_eq!(
            knock(&back.replace("callback", "favicon.ico"), "").await,
            404
        );
        assert_eq!(knock(&back, &format!("code=good&state={state}")).await, 200);
        let pass = waiting.await.unwrap().unwrap();
        assert_eq!(pass.header(), "Bearer a1");
        assert!(pass.ends_within(Duration::from_secs(60)) && pass.renews());
        let exchange = server
            .seen()
            .into_iter()
            .find(|r| r.starts_with("POST /token"))
            .unwrap();
        assert!(exchange.contains("code=good") && exchange.contains("code_verifier="));

        let next = renew(&client, &pass).await.unwrap();
        assert_eq!(next.header(), "Bearer a2");
        assert!(next.renews() && !next.ends_within(Duration::from_secs(60)));
        let over = Pass {
            refresh: Some("gone".to_owned()),
            ..next
        };
        assert_eq!(renew(&client, &over).await, Err(Trouble::SignIn(None)));
    }

    #[tokio::test]
    async fn a_no_in_the_browser_is_a_no() {
        let server = desk(|t| t).await;
        let client = client();
        let found = find(&client, &format!("{}/mcp", server.address), None)
            .await
            .unwrap();
        let visit = begin(&client, found).await.unwrap();
        let (back, state) = (visit.back.clone(), visit.state.clone());
        let waiting = tokio::spawn(async move { visit.finish(&client, SOON).await });
        knock(&back, &format!("error=access_denied&state={state}")).await;
        let said = waiting.await.unwrap().unwrap_err().to_string();
        assert!(said.contains("You said no"), "{said}");
    }

    #[tokio::test]
    async fn a_sign_in_that_is_not_right_is_not_used() {
        type Change = fn(String) -> String;
        let cases: [(Change, &str); 4] = [
            (|t| t.replace("/mcp\"", "/other\""), "another address"),
            (|t| t.replace("[\"S256\"]", "[\"plain\"]"), "PKCE"),
            (
                |t| {
                    t.replacen(
                        "\"token_endpoint\":\"http://127.0.0.1",
                        "\"token_endpoint\":\"http://evil.example",
                        1,
                    )
                },
                "not safe",
            ),
            (
                |t| {
                    t.replace(
                        "\"authorization_servers\":[\"http:",
                        "\"authorization_servers\":[\"ftp:",
                    )
                },
                "not safe",
            ),
        ];
        for (change, why) in cases {
            let server = desk(change).await;
            let said = find(&client(), &format!("{}/mcp", server.address), None)
                .await
                .unwrap_err()
                .to_string();
            assert!(said.contains(why), "{why}: {said}");
        }
    }

    #[tokio::test]
    async fn without_a_desk_it_asks_for_a_token() {
        let server = Server::start(|_| reply(404, "", "")).await;
        let said = find(&client(), &format!("{}/mcp", server.address), None)
            .await
            .unwrap_err();
        assert!(matches!(said, Trouble::Refused(_)));
    }

    #[test]
    fn reads_what_a_refusal_says() {
        let text = r#"Bearer realm="OAuth", resource_metadata="https://x.dev/r", scope="read write", error=invalid_token"#;
        assert_eq!(
            said(text, "resource_metadata").as_deref(),
            Some("https://x.dev/r")
        );
        assert_eq!(said(text, "scope").as_deref(), Some("read write"));
        assert_eq!(said(text, "error").as_deref(), Some("invalid_token"));
        assert_eq!(said(text, "nothing"), None);
    }
}
