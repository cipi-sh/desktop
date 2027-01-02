//! Asks a server what it offers, the way an assistant does when it starts.

use std::collections::VecDeque;
use std::process::Stdio;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, WWW_AUTHENTICATE};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{ChildStdin, ChildStdout, Command};
use url::Url;

/// What is spoken: every server that knows a newer one knows this too.
const VERSION: &str = "2025-06-18";
/// A tool list comes in pages. No honest one has more than these.
const PAGES: usize = 40;
/// A message longer than this is not read.
const LONGEST: usize = 8 * 1024 * 1024;

/// A tool of a server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tool {
    /// Its name, as the assistants call it.
    pub name: String,
    /// What it does, in the words of its maker.
    #[serde(default)]
    pub about: String,
    /// It says it changes nothing.
    #[serde(default)]
    pub looks: bool,
}

/// What a server said when it was asked.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Offer {
    /// What it calls itself.
    pub title: Option<String>,
    /// Its version.
    pub version: Option<String>,
    /// Its tools.
    pub tools: Vec<Tool>,
}

/// Why a server did not say what it offers.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Trouble {
    /// It wants to know who asks. What it said of how is in here.
    #[error("It wants you to sign in.")]
    SignIn(Option<String>),
    /// The access it was given is not good, or not enough.
    #[error("{0}")]
    Refused(String),
    /// Anything else.
    #[error("{0}")]
    Failed(String),
}

impl Trouble {
    pub(crate) fn because(why: impl Into<String>) -> Self {
        Self::Failed(why.into())
    }
}

/// A client that goes out as the app does. It follows no one elsewhere: what
/// it carries is for one address.
pub fn client(
    proxy: &cipi_core::network::ResolvedProxy,
    local: &cipi_checks::Local,
    patience: Duration,
) -> Result<Client, Trouble> {
    cipi_checks::client(proxy, Some(local), patience, |b| {
        b.redirect(reqwest::redirect::Policy::none())
    })
    .map_err(|e| Trouble::because(e.to_string()))
}

/// How a server is reached, with everything in its place.
pub enum Way {
    /// A command ready to start, with its folder and its variables.
    Command(Box<Command>),
    /// An address, with the headers it is sent.
    Address {
        /// Who goes there.
        client: Client,
        /// Where.
        url: String,
        /// With what.
        headers: Vec<(String, String)>,
    },
}

/// Starts or reaches the server, asks it for its tools and lets it go.
pub async fn try_out(way: Way, patience: Duration) -> Result<Offer, Trouble> {
    match way {
        Way::Command(command) => over_pipes(*command, patience).await,
        Way::Address {
            client,
            url,
            headers,
        } => tokio::time::timeout(patience, over_http(client, &url, &headers))
            .await
            .unwrap_or_else(|_| Err(Trouble::because("It did not answer in time."))),
    }
}

/// What both ways of speaking have in common.
trait Line {
    /// Sends a request and waits for its answer.
    async fn ask(&mut self, method: &str, params: Value) -> Result<Value, Trouble>;
    /// Says something that has no answer.
    async fn say(&mut self, method: &str) -> Result<(), Trouble>;
}

async fn look_around(line: &mut impl Line) -> Result<Offer, Trouble> {
    let hello = line
        .ask(
            "initialize",
            json!({
                "protocolVersion": VERSION,
                "capabilities": {},
                "clientInfo": { "name": "cipi-desktop", "version": env!("CARGO_PKG_VERSION") },
            }),
        )
        .await?;
    line.say("notifications/initialized").await?;
    let about = |key: &str| {
        hello
            .pointer(&format!("/serverInfo/{key}"))
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
            .map(str::to_owned)
    };
    let mut offer = Offer {
        title: about("title").or_else(|| about("name")),
        version: about("version"),
        tools: Vec::new(),
    };
    // A server may have no tools, only things to read.
    if hello.pointer("/capabilities/tools").is_none() {
        return Ok(offer);
    }
    let mut cursor: Option<String> = None;
    for _ in 0..PAGES {
        let params = cursor.map_or_else(|| json!({}), |c| json!({ "cursor": c }));
        let page = line.ask("tools/list", params).await?;
        for tool in page
            .get("tools")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let text = |key: &str| tool.get(key).and_then(Value::as_str).unwrap_or_default();
            if !text("name").is_empty() {
                offer.tools.push(Tool {
                    name: text("name").to_owned(),
                    about: text("description").trim().chars().take(600).collect(),
                    looks: tool.pointer("/annotations/readOnlyHint") == Some(&Value::Bool(true)),
                });
            }
        }
        cursor = page
            .get("nextCursor")
            .and_then(Value::as_str)
            .filter(|c| !c.is_empty())
            .map(str::to_owned);
        if cursor.is_none() {
            break;
        }
    }
    Ok(offer)
}

fn answer_in(message: &Value, id: u64) -> Option<Result<Value, Trouble>> {
    if message.get("id").and_then(Value::as_u64) != Some(id) || message.get("method").is_some() {
        return None;
    }
    if let Some(error) = message.get("error") {
        let said = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("no reason given");
        return Some(Err(Trouble::because(format!("It refused: {said}"))));
    }
    Some(Ok(message.get("result").cloned().unwrap_or(Value::Null)))
}

/// What a server may ask while it is asked.
fn reply_to(message: &Value) -> Option<Value> {
    let id = message.get("id").filter(|i| !i.is_null())?;
    let method = message.get("method")?.as_str()?;
    Some(if method == "ping" {
        json!({ "jsonrpc": "2.0", "id": id, "result": {} })
    } else {
        json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "Not here" } })
    })
}

// ── a command ──

struct Pipes {
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
    last: u64,
}

impl Pipes {
    async fn write(&mut self, message: &Value) -> Result<(), Trouble> {
        let gone = |_| Trouble::because("It stopped.");
        self.input
            .write_all(format!("{message}\n").as_bytes())
            .await
            .map_err(gone)?;
        self.input.flush().await.map_err(gone)
    }
}

impl Line for Pipes {
    async fn ask(&mut self, method: &str, params: Value) -> Result<Value, Trouble> {
        self.last += 1;
        let id = self.last;
        self.write(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await?;
        while let Ok(Some(line)) = self.output.next_line().await {
            // Some say other things first: only JSON counts.
            let Ok(message) = serde_json::from_str::<Value>(line.trim()) else {
                continue;
            };
            if let Some(answer) = answer_in(&message, id) {
                return answer;
            }
            if let Some(reply) = reply_to(&message) {
                self.write(&reply).await?;
            }
        }
        Err(Trouble::because("It stopped."))
    }

    async fn say(&mut self, method: &str) -> Result<(), Trouble> {
        self.write(&json!({ "jsonrpc": "2.0", "method": method }))
            .await
    }
}

async fn over_pipes(mut command: Command, patience: Duration) -> Result<Offer, Trouble> {
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    command.process_group(0);
    let program = command
        .as_std()
        .get_program()
        .to_string_lossy()
        .into_owned();
    let mut child = command.spawn().map_err(|e| {
        Trouble::because(if e.kind() == std::io::ErrorKind::NotFound {
            format!("{program} is not on this computer. Install it, then try again.")
        } else {
            format!("It did not start: {e}")
        })
    })?;
    let (Some(input), Some(output), Some(errors)) =
        (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        return Err(Trouble::because("It did not start."));
    };
    let complaint = tokio::spawn(last_lines(errors));
    let mut pipes = Pipes {
        input,
        output: BufReader::new(output).lines(),
        last: 0,
    };
    let said = tokio::time::timeout(patience, look_around(&mut pipes)).await;
    drop(pipes);
    // What it started goes with it: npx starts another program.
    #[cfg(unix)]
    if let Some(id) = child.id() {
        let _ = std::process::Command::new("/bin/kill")
            .args(["-TERM", "--", &format!("-{id}")])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    if tokio::time::timeout(Duration::from_secs(2), child.wait())
        .await
        .is_err()
    {
        let _ = child.start_kill();
    }
    let complained = tokio::time::timeout(Duration::from_secs(1), complaint)
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();
    let with_reason = |why: &str| {
        Trouble::because(if complained.is_empty() {
            why.to_owned()
        } else {
            format!("{why}\n{complained}")
        })
    };
    match said {
        Ok(Err(Trouble::Failed(why))) => Err(with_reason(&why)),
        Ok(said) => said,
        Err(_) => Err(with_reason("It did not answer in time.")),
    }
}

/// The last lines a program wrote where programs write errors.
async fn last_lines(from: impl tokio::io::AsyncRead + Unpin) -> String {
    let mut kept: VecDeque<String> = VecDeque::new();
    let mut lines = BufReader::new(from).split(b'\n');
    while let Ok(Some(line)) = lines.next_segment().await {
        let line = String::from_utf8_lossy(&line).trim_end().to_owned();
        if line.trim().is_empty() {
            continue;
        }
        if kept.len() == 6 {
            kept.pop_front();
        }
        kept.push_back(line.chars().take(400).collect());
    }
    kept.make_contiguous().join("\n")
}

// ── an address ──

struct Http {
    client: Client,
    url: Url,
    headers: HeaderMap,
    session: Option<HeaderValue>,
    version: Option<HeaderValue>,
    last: u64,
}

async fn over_http(
    client: Client,
    url: &str,
    headers: &[(String, String)],
) -> Result<Offer, Trouble> {
    let mut map = HeaderMap::new();
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| Trouble::because(format!("“{name}” is not a header name.")))?;
        let mut value = HeaderValue::from_str(value)
            .map_err(|_| Trouble::because(format!("The value of {name} cannot be sent.")))?;
        value.set_sensitive(true);
        map.insert(name, value);
    }
    let url = Url::parse(url).map_err(|_| Trouble::because("This is not an address."))?;
    let mut http = Http {
        client,
        url,
        headers: map,
        session: None,
        version: None,
        last: 0,
    };
    let said = look_around(&mut http).await;
    if http.session.is_some() {
        let bye = http.with(http.client.delete(http.url.clone()));
        let _ = tokio::time::timeout(Duration::from_secs(2), bye.send()).await;
    }
    said
}

impl Http {
    fn with(&self, request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        let mut request = request
            .headers(self.headers.clone())
            .header("Accept", "application/json, text/event-stream");
        if let Some(session) = &self.session {
            request = request.header("Mcp-Session-Id", session.clone());
        }
        if let Some(version) = &self.version {
            request = request.header("MCP-Protocol-Version", version.clone());
        }
        request
    }

    async fn post(&self, body: &Value) -> Result<reqwest::Response, Trouble> {
        let answer = self
            .with(self.client.post(self.url.clone()))
            .json(body)
            .send()
            .await
            .map_err(|e| {
                let host = self.url.host_str().unwrap_or_default();
                Trouble::because(cipi_checks::explain(&e, host).to_string())
            })?;
        let status = answer.status();
        if status.is_success() {
            return Ok(answer);
        }
        let given = self.headers.contains_key("authorization");
        Err(match status {
            StatusCode::UNAUTHORIZED if !given => Trouble::SignIn(
                answer
                    .headers()
                    .get(WWW_AUTHENTICATE)
                    .and_then(|v| v.to_str().ok())
                    .map(str::to_owned),
            ),
            StatusCode::UNAUTHORIZED => Trouble::Refused(
                "It does not accept this access any more, or not yet.".to_owned(),
            ),
            StatusCode::FORBIDDEN => {
                Trouble::Refused("It knows who you are, and says no.".to_owned())
            }
            s if s.is_redirection() => Trouble::because(
                answer
                    .headers()
                    .get("location")
                    .and_then(|v| v.to_str().ok())
                    .map_or_else(
                        || "It has moved.".to_owned(),
                        |to| format!("It has moved to {to}. Use that address, if you know it."),
                    ),
            ),
            StatusCode::NOT_FOUND => Trouble::because(
                "There is no MCP server at this address. It often ends with /mcp.",
            ),
            StatusCode::METHOD_NOT_ALLOWED => Trouble::because(
                "This address speaks the older way, or is a plain page. Look for one that ends with /mcp.",
            ),
            s => Trouble::because(format!("It answered {s}.")),
        })
    }
}

impl Line for Http {
    async fn ask(&mut self, method: &str, params: Value) -> Result<Value, Trouble> {
        self.last += 1;
        let id = self.last;
        let mut answer = self
            .post(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await?;
        if let Some(session) = answer.headers().get("mcp-session-id") {
            self.session = Some(session.clone());
        }
        let kind = answer
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_lowercase();
        let streamed = kind.starts_with("text/event-stream");
        let mut body: Vec<u8> = Vec::new();
        let mut found = None;
        while let Some(piece) = answer
            .chunk()
            .await
            .map_err(|_| Trouble::because("The connection was cut."))?
        {
            body.extend_from_slice(&piece);
            if body.len() > LONGEST {
                return Err(Trouble::because("Its answer is too long."));
            }
            if streamed {
                // The stream may stay open after the answer.
                found = events(&mut body).find_map(|m| answer_in(&m, id));
                if found.is_some() {
                    break;
                }
            }
        }
        let found = match found {
            Some(found) => found,
            None if streamed => {
                body.extend_from_slice(b"\n\n");
                events(&mut body)
                    .find_map(|m| answer_in(&m, id))
                    .unwrap_or_else(|| Err(Trouble::because("It closed without an answer.")))
            }
            None => {
                let message: Value = serde_json::from_slice(&body).map_err(|_| {
                    Trouble::because("What answers there is a page, not an MCP server.")
                })?;
                answer_in(&message, id)
                    .unwrap_or_else(|| Err(Trouble::because("It answered something else.")))
            }
        }?;
        if method == "initialize" {
            self.version = found
                .get("protocolVersion")
                .and_then(Value::as_str)
                .and_then(|v| HeaderValue::from_str(v).ok());
        }
        Ok(found)
    }

    async fn say(&mut self, method: &str) -> Result<(), Trouble> {
        self.post(&json!({ "jsonrpc": "2.0", "method": method }))
            .await
            .map(|_| ())
    }
}

/// Takes the events that are whole out of `body`, as the messages they carry.
fn events(body: &mut Vec<u8>) -> std::vec::IntoIter<Value> {
    let mut found = Vec::new();
    loop {
        let end = [&b"\n\n"[..], b"\r\n\r\n"]
            .iter()
            .filter_map(|mark| {
                body.windows(mark.len())
                    .position(|w| w == *mark)
                    .map(|at| at + mark.len())
            })
            .min();
        let Some(end) = end else { break };
        let event: Vec<u8> = body.drain(..end).collect();
        let data: Vec<String> = String::from_utf8_lossy(&event)
            .lines()
            .filter_map(|l| l.strip_prefix("data:").map(|d| d.trim_start().to_owned()))
            .collect();
        found.extend(serde_json::from_str::<Value>(&data.join("\n")));
    }
    found.into_iter()
}

/// The whole body of an answer, if it is short.
pub(crate) async fn short_text(mut answer: reqwest::Response) -> String {
    let mut body = Vec::new();
    while let Ok(Some(piece)) = answer.chunk().await {
        body.extend_from_slice(&piece);
        if body.len() > 512 * 1024 {
            break;
        }
    }
    String::from_utf8_lossy(&body).into_owned()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::testing::{reply, Server};

    fn shell(script: &str) -> Way {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", script]);
        Way::Command(Box::new(command))
    }
    async fn address(server: &Server, headers: &[(&str, &str)]) -> Result<Offer, Trouble> {
        let way = Way::Address {
            client: Client::builder().no_proxy().build().unwrap(),
            url: format!("{}/mcp", server.address),
            headers: headers
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
                .collect(),
        };
        try_out(way, Duration::from_secs(5)).await
    }

    const HELLO: &str = r#"{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"tides","version":"1.2"}}"#;

    #[tokio::test]
    async fn a_command_says_its_tools() {
        let script = format!(
            r#"echo starting; read a; echo '{{"jsonrpc":"2.0","id":9,"method":"ping"}}'; read pong
            case "$pong" in *'"id":9'*) ;; *) exit 3;; esac
            echo '{{"jsonrpc":"2.0","id":1,"result":{HELLO}}}'; read b; read c
            echo '{{"jsonrpc":"2.0","id":2,"result":{{"tools":[{{"name":"look","description":"Looks","annotations":{{"readOnlyHint":true}}}}],"nextCursor":"n"}}}}'
            read d; echo '{{"jsonrpc":"2.0","id":3,"result":{{"tools":[{{"name":"change"}}]}}}}'; read e"#
        );
        let offer = try_out(shell(&script), Duration::from_secs(5))
            .await
            .unwrap();
        assert_eq!(offer.title.as_deref(), Some("tides"));
        let tools: Vec<_> = offer
            .tools
            .iter()
            .map(|t| (t.name.as_str(), t.looks))
            .collect();
        assert_eq!(tools, [("look", true), ("change", false)]);
    }

    #[tokio::test]
    async fn a_command_that_fails_says_why() {
        let said = try_out(
            shell("echo 'no key given' >&2; exit 1"),
            Duration::from_secs(5),
        )
        .await
        .unwrap_err()
        .to_string();
        assert!(said.contains("no key given"), "{said}");
        let missing = Way::Command(Box::new(Command::new("cipi-no-such-program")));
        let said = try_out(missing, Duration::from_secs(5)).await.unwrap_err();
        assert!(said.to_string().contains("is not on this computer"));
        let slow = try_out(shell("sleep 30"), Duration::from_millis(300)).await;
        assert!(slow.unwrap_err().to_string().contains("in time"));
    }

    #[tokio::test]
    async fn an_address_answers_in_json_or_in_a_stream() {
        for streamed in [false, true] {
            let server = Server::start(move |request| {
                let wrap = |id: u32, result: &str| {
                    let message = format!(r#"{{"jsonrpc":"2.0","id":{id},"result":{result}}}"#);
                    if streamed {
                        reply(
                            200,
                            "Content-Type: text/event-stream\r\nMcp-Session-Id: s1\r\n",
                            &format!("event: message\ndata: {message}\n\n"),
                        )
                    } else {
                        reply(
                            200,
                            "Content-Type: application/json\r\nMcp-Session-Id: s1\r\n",
                            &message,
                        )
                    }
                };
                if request.starts_with("DELETE") {
                    reply(200, "", "")
                } else if request.contains("\"initialize\"") {
                    wrap(1, HELLO)
                } else if request.contains("notifications/") {
                    reply(202, "", "")
                } else {
                    wrap(2, r#"{"tools":[{"name":"look"}]}"#)
                }
            })
            .await;
            let offer = address(&server, &[("X-Key", "k1")]).await.unwrap();
            assert_eq!(offer.tools.len(), 1);
            let seen = server.seen();
            let lists = seen
                .iter()
                .find(|r| r.contains("tools/list"))
                .unwrap()
                .to_lowercase();
            assert!(lists.contains("mcp-session-id: s1") && lists.contains("x-key: k1"));
            assert!(lists.contains("mcp-protocol-version: 2025-06-18"));
            assert!(seen.last().unwrap().starts_with("DELETE"));
        }
    }

    #[tokio::test]
    async fn an_address_that_refuses_says_what_to_do() {
        let server = Server::start(|_| {
            reply(
                401,
                "WWW-Authenticate: Bearer resource_metadata=\"https://x.dev/r\"\r\n",
                "",
            )
        })
        .await;
        let asked = address(&server, &[]).await.unwrap_err();
        assert!(matches!(asked, Trouble::SignIn(Some(how)) if how.contains("x.dev/r")));
        let refused = address(&server, &[("Authorization", "Bearer old")])
            .await
            .unwrap_err();
        assert!(matches!(refused, Trouble::Refused(_)));
        let page =
            Server::start(|_| reply(200, "Content-Type: text/html\r\n", "<h1>Hi</h1>")).await;
        assert!(address(&page, &[])
            .await
            .unwrap_err()
            .to_string()
            .contains("a page"));
    }

    #[test]
    fn events_wait_to_be_whole() {
        let mut body = b": hi\n\ndata: {\"a\":\ndata: 1}\n\ndata: {\"b\"".to_vec();
        let found: Vec<Value> = events(&mut body).collect();
        assert_eq!(found, [json!({ "a": 1 })]);
        assert_eq!(body, b"data: {\"b\"");
    }
}
