//! Ollama while it runs: on a port of its own, for this computer only, and
//! only as long as Cipi needs it.

use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::process::{Child, Command};

use crate::{At as _, Trouble};

/// How long it may take to be ready.
const START: Duration = Duration::from_secs(20);
/// How long a short question may take.
const ASK: Duration = Duration::from_secs(20);
/// How long a trial may take: the model is read from the disk first.
const TRIAL: Duration = Duration::from_secs(600);
/// How long a model stays in memory after its last word.
const KEEP: &str = "10m";

/// Ollama, running. It stops with this.
#[derive(Debug)]
pub struct Server {
    child: Child,
    port: u16,
    context: u32,
    note: PathBuf,
}

impl Server {
    /// Starts `program`. Each conversation keeps `context` tokens in mind.
    /// `folder` gets its log; `variables` are how it goes out to get models.
    pub async fn start(
        program: &Path,
        folder: &Path,
        context: u32,
        variables: &[(String, String)],
    ) -> Result<Self, Trouble> {
        std::fs::create_dir_all(folder)?;
        let note = folder.join("server.pid");
        reap(&note).await;
        let port = free_port()?;
        let log = std::fs::File::create(folder.join("server.log"))?;
        let mut command = Command::new(program);
        command
            .arg("serve")
            .envs(variables.iter().cloned())
            .env("OLLAMA_HOST", format!("127.0.0.1:{port}"))
            .env("OLLAMA_CONTEXT_LENGTH", context.to_string())
            .env("OLLAMA_KEEP_ALIVE", KEEP)
            // One at a time: two would not fit, or would slow each other down.
            .env("OLLAMA_NUM_PARALLEL", "1")
            .env("OLLAMA_MAX_LOADED_MODELS", "1")
            // A download that was stopped goes on from where it was.
            .env("OLLAMA_NOPRUNE", "1")
            // What is asked here is answered here.
            .env("OLLAMA_NO_CLOUD", "1")
            .stdin(Stdio::null())
            .stdout(log.try_clone()?)
            .stderr(log)
            .kill_on_drop(true);
        #[cfg(unix)]
        command.process_group(0);
        let child = command.spawn()?;
        if let Some(id) = child.id() {
            let _ = std::fs::File::create(&note).and_then(|mut f| write!(f, "{id}"));
        }
        let mut server = Self {
            child,
            port,
            context,
            note,
        };
        let since = Instant::now();
        while since.elapsed() < START {
            if let Ok(Some(_)) = server.child.try_wait() {
                break;
            }
            if server.api().get("version").await.is_ok() {
                return Ok(server);
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        let said = std::fs::read_to_string(folder.join("server.log")).unwrap_or_default();
        let last = said.lines().last().unwrap_or_default().to_owned();
        server.stop().await;
        Err(Trouble::because(format!("Ollama did not start. {last}")))
    }

    /// How much each conversation keeps in mind, in tokens.
    #[must_use]
    pub fn context(&self) -> u32 {
        self.context
    }

    /// Whether it is still there.
    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Who speaks to it.
    #[must_use]
    pub fn api(&self) -> Api {
        Api::at(format!("http://127.0.0.1:{}", self.port))
    }

    /// Stops it, and the model with it.
    pub async fn stop(mut self) {
        self.ask_to_stop();
        if tokio::time::timeout(Duration::from_secs(5), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
        }
    }

    /// Asks it to stop and does not wait: for when the app goes.
    pub fn ask_to_stop(&self) {
        if let Some(id) = self.child.id() {
            stop(id);
        }
        let _ = std::fs::remove_file(&self.note);
    }
}

fn stop(id: u32) {
    #[cfg(unix)]
    if let Ok(id) = i32::try_from(id) {
        let _ = nix::sys::signal::kill(
            nix::unistd::Pid::from_raw(id),
            nix::sys::signal::Signal::SIGTERM,
        );
    }
}

/// Stops the one of an app that ended without a goodbye. By now its number may
/// be somebody else's, so it has to say what it is.
async fn reap(note: &Path) {
    let Some(id) = std::fs::read_to_string(note)
        .ok()
        .and_then(|text| text.trim().parse::<u32>().ok())
    else {
        return;
    };
    let said = Command::new("ps")
        .args(["-p", &id.to_string(), "-o", "command="])
        .stderr(Stdio::null())
        .output()
        .await;
    let what = said.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned());
    if what.is_ok_and(|w| w.contains("ollama") && w.ends_with(" serve")) {
        stop(id);
    }
    let _ = std::fs::remove_file(note);
}

fn free_port() -> Result<u16, Trouble> {
    let held = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    Ok(held.local_addr()?.port())
}

/// The model in memory now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Loaded {
    /// Its name.
    pub id: String,
    /// What it takes, in bytes.
    pub size: u64,
    /// How much of that the graphics hold. The rest makes it slow.
    pub graphics: u64,
}

/// How fast a model was here.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Speed {
    /// Tokens it reads in a second.
    pub reads: f64,
    /// Tokens it writes in a second.
    pub writes: f64,
}

/// Who speaks to a running Ollama.
#[derive(Debug, Clone)]
pub struct Api {
    base: String,
}

impl Api {
    /// The one that answers at `base`.
    #[must_use]
    pub fn at(base: String) -> Self {
        Self { base }
    }

    /// Where it answers, for the assistants.
    #[must_use]
    pub fn base(&self) -> &str {
        &self.base
    }

    fn client() -> Result<reqwest::Client, Trouble> {
        // It is on this computer: no proxy is on the way.
        reqwest::Client::builder()
            .no_proxy()
            .build()
            .map_err(|e| Trouble::because(e.to_string()))
    }

    async fn get(&self, what: &str) -> Result<Value, Trouble> {
        let ask = Self::client()?.get(format!("{}/api/{what}", self.base));
        read(ask.timeout(ASK).send().await).await
    }

    async fn post(&self, what: &str, body: &Value, patience: Duration) -> Result<Value, Trouble> {
        let ask = Self::client()?.post(format!("{}/api/{what}", self.base));
        read(ask.timeout(patience).json(body).send().await).await
    }

    /// Gets `id`. `on` is told how many bytes came, of how many. It goes on
    /// from where it was, if it was stopped: dropping this stops it.
    pub async fn get_model(&self, id: &str, mut on: impl FnMut(u64, u64)) -> Result<(), Trouble> {
        let mut answer = Self::client()?
            .post(format!("{}/api/pull", self.base))
            .json(&json!({ "model": id }))
            .send()
            .await
            .map_err(|e| Trouble::network("The model could not be downloaded", &e))?;
        let (mut kept, mut layers, mut over) = (Vec::new(), Layers::default(), false);
        while let Some(bytes) = answer
            .chunk()
            .await
            .map_err(|e| Trouble::network("The download stopped", &e))?
        {
            kept.extend_from_slice(&bytes);
            while let Some(end) = kept.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = kept.drain(..=end).collect();
                let Ok(said) = serde_json::from_slice::<Value>(&line) else {
                    continue;
                };
                if let Some(why) = said.at("error").as_str() {
                    return Err(Trouble::because(in_words(why)));
                }
                over |= said.at("status") == "success";
                if let Some((done, total)) = layers.hear(&said) {
                    on(done, total);
                }
            }
        }
        if over {
            return Ok(());
        }
        let why = serde_json::from_slice::<Value>(&kept)
            .ok()
            .and_then(|v| v.at("error").as_str().map(in_words));
        Err(Trouble::because(why.unwrap_or_else(|| {
            "The download stopped before its end.".to_owned()
        })))
    }

    /// Takes `id` off the disk.
    pub async fn remove(&self, id: &str) -> Result<(), Trouble> {
        let ask = Self::client()?
            .delete(format!("{}/api/delete", self.base))
            .timeout(ASK)
            .json(&json!({ "model": id }));
        read(ask.send().await).await.map(|_| ())
    }

    /// The model in memory now.
    pub async fn loaded(&self) -> Result<Option<Loaded>, Trouble> {
        let all = self.get("ps").await?;
        Ok(all.at("models").get(0).map(|m| Loaded {
            id: m.at("name").as_str().unwrap_or_default().to_owned(),
            size: m.at("size").as_u64().unwrap_or(0),
            graphics: m.at("size_vram").as_u64().unwrap_or(0),
        }))
    }

    /// Lets go of the memory of `id`.
    pub async fn unload(&self, id: &str) -> Result<(), Trouble> {
        let body = json!({ "model": id, "keep_alive": 0 });
        self.post("generate", &body, ASK).await.map(|_| ())
    }

    /// Has `id` read a page of code and write a few lines, to see how fast it
    /// is here.
    pub async fn speed(&self, id: &str) -> Result<Speed, Trouble> {
        // A page it has just read is not read again, so each one is new.
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let mut page = String::new();
        for n in 0..70 {
            let _ = writeln!(
                page,
                "function item_{n}(int $a): int {{ return $a * {n} + 1; }}"
            );
        }
        let body = json!({
            "model": id,
            "prompt": format!("// {now}\n{page}\nWrite a PHP class that does the same."),
            "stream": false,
            "options": { "num_predict": 60 },
        });
        speed_in(&self.post("generate", &body, TRIAL).await?)
            .ok_or_else(|| Trouble::because("The model said nothing, so its speed is not known."))
    }
}

/// Reads an answer, or why there is none.
async fn read(answer: Result<reqwest::Response, reqwest::Error>) -> Result<Value, Trouble> {
    let answer = answer.map_err(|e| Trouble::network("Ollama did not answer", &e))?;
    let good = answer.status().is_success();
    let text = answer.text().await.unwrap_or_default();
    let said: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if good {
        return Ok(said);
    }
    Err(Trouble::because(match said.at("error").as_str() {
        Some(why) => in_words(why),
        None => "Ollama could not do it.".to_owned(),
    }))
}

/// What Ollama says of a trouble, for who does not know it.
fn in_words(why: &str) -> String {
    let low = why.to_lowercase();
    if low.contains("newer version") {
        return "This model needs a newer Ollama than the one Cipi uses.".to_owned();
    }
    if low.contains("file does not exist") || low.contains("not found") {
        return "There is no such model in Ollama's library.".to_owned();
    }
    if low.contains("no space") {
        return "There is no room left on the disk.".to_owned();
    }
    if low.contains("no such host") || low.contains("dial tcp") || low.contains("i/o timeout") {
        return "Ollama's library cannot be reached. Look at the internet connection.".to_owned();
    }
    let mut letters = why.trim().chars();
    let first = letters.next().map(|c| c.to_uppercase().to_string());
    let text = format!("{}{}", first.unwrap_or_default(), letters.as_str());
    if text.ends_with(['.', '!', '?']) {
        text
    } else {
        format!("{text}.")
    }
}

#[allow(clippy::cast_precision_loss)]
fn speed_in(said: &Value) -> Option<Speed> {
    let rate = |count: &str, time: &str| {
        let (count, time) = (said.at(count).as_u64()?, said.at(time).as_u64()?);
        (count > 0 && time > 0).then(|| count as f64 / (time as f64 / 1e9))
    };
    Some(Speed {
        reads: rate("prompt_eval_count", "prompt_eval_duration")?,
        writes: rate("eval_count", "eval_duration")?,
    })
}

/// A model comes in layers, each with its own count.
#[derive(Default)]
struct Layers(Vec<(String, u64, u64)>);

impl Layers {
    /// What came so far, if `said` is about that.
    fn hear(&mut self, said: &Value) -> Option<(u64, u64)> {
        let (layer, total) = (said.at("digest").as_str()?, said.at("total").as_u64()?);
        let done = said.at("completed").as_u64().unwrap_or(0);
        match self.0.iter_mut().find(|l| l.0 == layer) {
            Some(known) => known.1 = done,
            None => self.0.push((layer.to_owned(), done, total)),
        }
        Some((
            self.0.iter().map(|l| l.1).sum(),
            self.0.iter().map(|l| l.2).sum(),
        ))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn the_layers_of_a_model_add_up() {
        let mut layers = Layers::default();
        assert_eq!(layers.hear(&json!({ "status": "pulling manifest" })), None);
        let of = |digest: &str, total: u64, completed: u64| json!({ "digest": digest, "total": total, "completed": completed });
        assert_eq!(layers.hear(&of("a", 100, 0)), Some((0, 100)));
        assert_eq!(layers.hear(&of("a", 100, 60)), Some((60, 100)));
        assert_eq!(layers.hear(&of("b", 50, 10)), Some((70, 150)));
        assert_eq!(layers.hear(&of("a", 100, 100)), Some((110, 150)));
    }

    #[test]
    fn the_speed_is_what_it_did_in_the_time_it_took() {
        let said = json!({ "prompt_eval_count": 2000, "prompt_eval_duration": 4_000_000_000_u64, "eval_count": 60, "eval_duration": 3_000_000_000_u64 });
        let speed = speed_in(&said).unwrap();
        assert!((speed.reads - 500.0).abs() < 0.1 && (speed.writes - 20.0).abs() < 0.1);
        assert_eq!(speed_in(&json!({ "eval_count": 0 })), None);
    }

    #[test]
    fn troubles_are_said_in_words() {
        assert!(in_words("pull model manifest: file does not exist").contains("no such model"));
        assert!(in_words("write /x: no space left on device").contains("no room"));
        assert!(in_words(
            "The model you are attempting to pull requires a newer version of Ollama."
        )
        .contains("newer Ollama"));
        assert_eq!(in_words("something odd"), "Something odd.");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn one_that_does_not_start_says_why_and_leaves_nothing() {
        use std::os::unix::fs::PermissionsExt as _;
        let folder = tempfile::tempdir().unwrap();
        let program = folder.path().join("ollama");
        std::fs::write(&program, "#!/bin/sh\necho Error: no luck\nexit 1\n").unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let why = Server::start(&program, folder.path(), 4096, &[])
            .await
            .unwrap_err();
        assert!(why.to_string().contains("no luck"), "{why}");
        assert!(!folder.path().join("server.pid").exists());
    }

    /// With a real one: `OLLAMA_PROGRAM=… OLLAMA_MODELS=… OLLAMA_TINY=qwen3.5:0.8b`.
    #[tokio::test]
    #[ignore = "needs Ollama and a model"]
    async fn a_real_one_runs_a_model() {
        let program = std::env::var("OLLAMA_PROGRAM").unwrap();
        let tiny = std::env::var("OLLAMA_TINY").unwrap();
        let folder = tempfile::tempdir().unwrap();
        let mut server = Server::start(Path::new(&program), folder.path(), 8192, &[])
            .await
            .unwrap();
        let api = server.api();
        let mut last = (0, 0);
        api.get_model(&tiny, |done, total| last = (done, total))
            .await
            .unwrap();
        assert!(last.0 == last.1 && last.1 > 0, "{last:?}");
        let models = Path::new(&std::env::var("OLLAMA_MODELS").unwrap()).to_path_buf();
        let here = crate::library::on_disk(&models);
        assert!(here.iter().any(|m| m.id == tiny && m.tools), "{here:?}");
        let speed = api.speed(&tiny).await.unwrap();
        assert!(
            speed.reads > speed.writes && speed.writes > 0.5,
            "{speed:?}"
        );
        assert_eq!(api.loaded().await.unwrap().unwrap().id, tiny);
        api.unload(&tiny).await.unwrap();
        let why = api.get_model("there-is-no-such-model", |_, _| {}).await;
        assert!(why.unwrap_err().to_string().contains("no such model"));
        assert!(server.alive());
        server.stop().await;
        assert!(!folder.path().join("server.pid").exists());
    }
}
