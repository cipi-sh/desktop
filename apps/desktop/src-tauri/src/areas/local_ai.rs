//! Coding models on this computer: which ones it can run, getting them, and
//! lending them to Claude Code and Codex. `cipi-local-ai` has what it takes;
//! this holds what runs and tells the UI how it goes.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use cipi_core::network::ResolvedProxy;
use cipi_local_ai::computer::{Computer, Graphics};
use cipi_local_ai::library::{self, Found, Here};
use cipi_local_ai::models::{self, Model, Verdict, MODELS, SHORT_CONTEXT, SPARE};
use cipi_local_ai::program::{self, Program};
use cipi_local_ai::server::{Loaded, Server, Speed};
use cipi_local_ai::{Client, Trouble};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use super::assistants::put;
use super::{local_shell, toolbox, Areas};
use crate::error::GuiError;

/// Sent to every window while something comes down, and when it is over.
const CHANGED: &str = "local-ai";
/// How often a download says how far it is.
const TELL: Duration = Duration::from_millis(300);

impl From<Trouble> for GuiError {
    fn from(e: Trouble) -> Self {
        Self {
            code: "local_ai".to_owned(),
            message: e.to_string(),
        }
    }
}

/// What runs for the local models.
#[derive(Default)]
pub struct LocalAi {
    server: tokio::sync::Mutex<Option<Server>>,
    jobs: Mutex<HashMap<String, Job>>,
    /// The turns of the assistants that use it now.
    turns: AtomicUsize,
}

/// A model on its way here.
struct Job {
    at: Step,
    task: Option<tauri::async_runtime::JoinHandle<()>>,
}

/// How far a model is.
#[derive(Debug, Clone, Serialize)]
pub struct Step {
    id: String,
    /// Ollama comes first, where it is not here yet.
    part: &'static str,
    done: u64,
    total: u64,
}

/// What the windows are told.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum News {
    Going(Step),
    Ready { id: String },
    Failed { id: String, why: String },
    Stopped { id: String },
}

fn local(app: &AppHandle) -> State<'_, LocalAi> {
    if app.try_state::<LocalAi>().is_none() {
        app.manage(LocalAi::default());
    }
    app.state::<LocalAi>()
}

fn locked<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

fn err(message: impl Into<String>) -> GuiError {
    Trouble::because(message).into()
}

fn folder(app: &AppHandle) -> PathBuf {
    app.state::<Areas>().folder().join("local-ai")
}

fn models_folder() -> Result<PathBuf, GuiError> {
    library::folder().ok_or_else(|| GuiError::internal("This user has no home folder."))
}

/// The models on this computer that can work with the tools of an assistant,
/// the best one first.
pub fn able() -> Vec<String> {
    let mut all: Vec<Here> = models_folder()
        .map(|folder| library::on_disk(&folder))
        .unwrap_or_default();
    all.retain(|m| m.tools);
    // Those of the list are in order of size, which is about that of skill.
    all.sort_by_key(|m| std::cmp::Reverse(MODELS.iter().position(|k| k.id == m.id)));
    all.into_iter().map(|m| m.id).collect()
}

async fn find_program(app: &AppHandle) -> Option<Program> {
    program::find(&local_shell::login_path().await, &folder(app)).await
}

/// How what Cipi starts reaches the internet, as the app does.
fn way_out(proxy: &ResolvedProxy) -> Vec<(String, String)> {
    let mut all = vec![("NO_PROXY".to_owned(), {
        let own = ["127.0.0.1".to_owned(), "localhost".to_owned()];
        own.iter()
            .chain(&proxy.bypass)
            .cloned()
            .collect::<Vec<_>>()
            .join(",")
    })];
    if let Some(url) = proxy.https.as_ref().or(proxy.http.as_ref()) {
        all.push(("HTTPS_PROXY".to_owned(), url.as_str().to_owned()));
    }
    all
}

/// Ollama, running with a memory of `context` tokens. One with another memory
/// gives its place, unless somebody is using it.
async fn running<'a>(
    app: &AppHandle,
    local: &'a LocalAi,
    context: Option<u32>,
) -> Result<tokio::sync::MutexGuard<'a, Option<Server>>, GuiError> {
    let mut server = local.server.lock().await;
    let busy = local.turns.load(Ordering::SeqCst) > 0 || !locked(&local.jobs).is_empty();
    if let Some(mut old) = server.take() {
        let fits = context.is_none_or(|c| c == old.context());
        if old.alive() && (fits || busy) {
            *server = Some(old);
            return Ok(server);
        }
        old.stop().await;
    }
    let program = find_program(app)
        .await
        .ok_or_else(|| err("Ollama, which runs the models, is not here yet."))?;
    let (proxy, _) = toolbox::surroundings().await?;
    let context = context.unwrap_or(SHORT_CONTEXT);
    let new = Server::start(&program.path, &folder(app), context, &way_out(&proxy)).await?;
    *server = Some(new);
    Ok(server)
}

fn verdict(computer: &Computer, id: &str, size: u64) -> Verdict {
    models::known(id).map_or_else(|| models::unknown_on(computer, size), |m| m.on(computer))
}

// ── for the assistants ──

/// A model ready to answer, for as long as this lasts.
pub struct Lent {
    app: AppHandle,
    /// Its name.
    pub model: String,
    /// Where it answers.
    pub base: String,
    /// How much it keeps in mind, in tokens.
    pub context: u32,
}

impl Drop for Lent {
    fn drop(&mut self) {
        local(&self.app).turns.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Gets `wanted` ready, or the best one there is.
pub async fn lend(app: &AppHandle, wanted: Option<&str>) -> Result<Lent, GuiError> {
    let here = library::on_disk(&models_folder()?);
    let model = wanted
        .filter(|w| here.iter().any(|m| m.id == *w && m.tools))
        .map(str::to_owned)
        .or_else(|| able().into_iter().next())
        .ok_or_else(|| err("There is no model on this computer yet. Choose one in the settings, in Local models."))?;
    let size = here.iter().find(|m| m.id == model).map_or(0, |m| m.size);
    let computer = Computer::here(&models_folder()?).await;
    let wanted = verdict(&computer, &model, size).context;
    let local = local(app);
    let server = running(app, &local, Some(wanted)).await?;
    let (base, context) = server
        .as_ref()
        .map(|s| (s.api().base().to_owned(), s.context()))
        .ok_or_else(|| err("Ollama stopped."))?;
    local.turns.fetch_add(1, Ordering::SeqCst);
    Ok(Lent {
        app: app.clone(),
        model,
        base,
        context,
    })
}

/// When the app goes, what it started goes too.
pub fn stop(app: &AppHandle) {
    if let Some(local) = app.try_state::<LocalAi>() {
        if let Ok(server) = local.server.try_lock() {
            if let Some(server) = server.as_ref() {
                server.ask_to_stop();
            }
        }
    }
}

// ── for its page ──

/// A model, as its page shows it.
#[derive(Debug, Serialize)]
pub struct Shown {
    #[serde(flatten)]
    model: &'static Model,
    #[serde(flatten)]
    verdict: Verdict,
    here: bool,
    speed: Option<Speed>,
}

/// One that is here and that Cipi does not propose.
#[derive(Debug, Serialize)]
pub struct Other {
    #[serde(flatten)]
    here: Here,
    #[serde(flatten)]
    verdict: Verdict,
    speed: Option<Speed>,
}

/// Ollama, as its page shows it.
#[derive(Debug, Serialize)]
pub struct Runner {
    /// The version that is here, or none.
    version: Option<String>,
    /// Whether it is the one Cipi got.
    own: bool,
    /// What has to come down for it, in bytes, where there is one for this
    /// kind of computer.
    size: Option<u64>,
}

/// Everything about the local models.
#[derive(Debug, Serialize)]
pub struct View {
    computer: Computer,
    runner: Runner,
    /// The one to start with, if any is worth it.
    best: Option<&'static str>,
    models: Vec<Shown>,
    others: Vec<Other>,
    loaded: Option<Loaded>,
    coming: Vec<Step>,
    /// What must stay free on the disk, besides the model.
    spare: u64,
}

fn speeds(folder: &Path) -> HashMap<String, Speed> {
    std::fs::read(folder.join("speeds.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn local_ai_view(app: AppHandle) -> Result<View, GuiError> {
    let models = models_folder()?;
    let (computer, program) = tokio::join!(Computer::here(&models), find_program(&app));
    let here = library::on_disk(&models);
    let speeds = speeds(&folder(&app));
    let local = local(&app);
    // One that is busy starting says nothing yet.
    let api = match local.server.try_lock() {
        Ok(server) => server.as_ref().map(Server::api),
        Err(_) => None,
    };
    let loaded = match api {
        Some(api) => api.loaded().await.ok().flatten(),
        None => None,
    };
    let coming = locked(&local.jobs).values().map(|j| j.at.clone()).collect();
    Ok(View {
        best: models::best(&computer).map(|m| m.id),
        runner: Runner {
            size: program::pack().map(|p| p.size),
            own: program.as_ref().is_some_and(|p| p.own),
            version: program.map(|p| p.version),
        },
        models: MODELS
            .iter()
            .map(|model| Shown {
                model,
                verdict: model.on(&computer),
                here: here.iter().any(|h| h.id == model.id),
                speed: speeds.get(model.id).copied(),
            })
            .collect(),
        others: here
            .into_iter()
            .filter(|h| models::known(&h.id).is_none())
            .map(|here| Other {
                verdict: models::unknown_on(&computer, here.size),
                speed: speeds.get(&here.id).copied(),
                here,
            })
            .collect(),
        computer,
        loaded,
        coming,
        spare: SPARE,
    })
}

/// A model somebody heard of, before it is downloaded.
#[derive(Debug, Serialize)]
pub struct Looked {
    #[serde(flatten)]
    found: Found,
    #[serde(flatten)]
    verdict: Verdict,
}

#[tauri::command]
pub async fn local_ai_look(typed: String) -> Result<Looked, GuiError> {
    let id = library::name_in(&typed)?;
    let found = library::find(&client().await?, &id).await?;
    let computer = Computer::here(&models_folder()?).await;
    Ok(Looked {
        verdict: verdict(&computer, &id, found.size),
        found,
    })
}

async fn client() -> Result<Client, GuiError> {
    let (proxy, local) = toolbox::surroundings().await?;
    let patient = cipi_local_ai::for_large_files;
    cipi_checks::client(&proxy, Some(&local), TELL, patient)
        .map_err(|e| GuiError::internal(e.to_string()))
}

/// Starts to get `id`, and Ollama before it where it is not here. How it goes
/// comes as [`CHANGED`].
#[tauri::command]
pub async fn local_ai_get(app: AppHandle, id: String) -> Result<(), GuiError> {
    let id = library::name_in(&id)?;
    let local = local(&app);
    if locked(&local.jobs).contains_key(&id) {
        return Ok(());
    }
    let at = Step {
        id: id.clone(),
        part: "model",
        done: 0,
        total: 0,
    };
    locked(&local.jobs).insert(id.clone(), Job { at, task: None });
    let task = tauri::async_runtime::spawn({
        let (app, id) = (app.clone(), id.clone());
        async move {
            let ended = bring(&app, &id).await;
            locked(&self::local(&app).jobs).remove(&id);
            let news = match ended {
                Ok(()) => News::Ready { id },
                Err(e) => News::Failed { id, why: e.message },
            };
            let _ = app.emit(CHANGED, news);
        }
    });
    // It may be over already.
    if let Some(job) = locked(&local.jobs).get_mut(&id) {
        job.task = Some(task);
    }
    Ok(())
}

/// Tells how far `id` is, not too often.
fn teller<'a>(app: &'a AppHandle, id: &'a str, part: &'static str) -> impl FnMut(u64, u64) + 'a {
    let mut last: Option<Instant> = None;
    move |done, total| {
        if last.is_some_and(|l| l.elapsed() < TELL) && done < total {
            return;
        }
        last = Some(Instant::now());
        let at = Step {
            id: id.to_owned(),
            part,
            done,
            total,
        };
        if let Some(job) = locked(&local(app).jobs).get_mut(id) {
            job.at = at.clone();
        }
        let _ = app.emit(CHANGED, News::Going(at));
    }
}

async fn bring(app: &AppHandle, id: &str) -> Result<(), GuiError> {
    let models = models_folder()?;
    let computer = Computer::here(&models).await;
    let size = match models::known(id) {
        Some(model) => model.size,
        None => library::find(&client().await?, id).await?.size,
    };
    let missing = find_program(app).await.is_none();
    let program_size = program::pack().filter(|_| missing).map_or(0, |p| p.size);
    room_for(computer.free, size + 3 * program_size)?;
    if missing {
        let cuda = computer.graphics == Graphics::Card && computer.chip.starts_with("NVIDIA");
        let on = teller(app, id, "program");
        program::install(&client().await?, &folder(app), cuda, on).await?;
    }
    let api = {
        let local = local(app);
        let server = running(app, &local, None).await?;
        server.as_ref().map(Server::api)
    };
    let api = api.ok_or_else(|| err("Ollama stopped."))?;
    // It learns how much there is a piece at a time.
    let mut on = teller(app, id, "model");
    api.get_model(id, |done, total| on(done, total.max(size)))
        .await?;
    Ok(())
}

/// A full disk is worse than no model.
fn room_for(free: Option<u64>, size: u64) -> Result<(), GuiError> {
    let needed = size + SPARE;
    match free {
        Some(free) if free < needed => Err(err(format!(
            "There is not enough room on the disk: it takes {} GB with some to spare, and {} GB are free.",
            needed.div_ceil(1_000_000_000),
            free / 1_000_000_000
        ))),
        _ => Ok(()),
    }
}

/// Stops getting `id`. What came stays, for when one goes on.
#[tauri::command]
pub async fn local_ai_stop(app: AppHandle, id: String) -> Result<(), GuiError> {
    let job = locked(&local(&app).jobs).remove(&id);
    if let Some(job) = job {
        if let Some(task) = job.task {
            task.abort();
        }
        let _ = app.emit(CHANGED, News::Stopped { id });
    }
    Ok(())
}

/// Takes `id` off the disk.
#[tauri::command]
pub async fn local_ai_remove(app: AppHandle, id: String) -> Result<(), GuiError> {
    let local = local(&app);
    let api = running(&app, &local, None).await?.as_ref().map(Server::api);
    if let Some(api) = api {
        api.remove(&id).await?;
    }
    Ok(())
}

/// Has `id` read and write a little, to see how fast it is here.
#[tauri::command]
pub async fn local_ai_try(app: AppHandle, id: String) -> Result<Speed, GuiError> {
    let lent = lend(&app, Some(&id)).await?;
    let api = cipi_local_ai::server::Api::at(lent.base.clone());
    let speed = api.speed(&id).await?;
    let folder = folder(&app);
    let mut all = speeds(&folder);
    all.insert(id, speed);
    let json = serde_json::to_vec_pretty(&all).map_err(|e| GuiError::internal(e.to_string()))?;
    put(&folder.join("speeds.json"), &json)?;
    Ok(speed)
}

/// Gives back the memory the model takes now.
#[tauri::command]
pub async fn local_ai_free(app: AppHandle) -> Result<(), GuiError> {
    let local = local(&app);
    let api = local.server.lock().await.as_ref().map(Server::api);
    if let Some(api) = api {
        if let Some(loaded) = api.loaded().await? {
            api.unload(&loaded.id).await?;
        }
    }
    Ok(())
}

/// Takes away the Ollama that Cipi got. The models stay.
#[tauri::command]
pub async fn local_ai_remove_runner(app: AppHandle) -> Result<(), GuiError> {
    let local = local(&app);
    let busy = local.turns.load(Ordering::SeqCst) > 0 || !locked(&local.jobs).is_empty();
    if busy {
        return Err(err("A model is at work. Try again when it is done."));
    }
    let mut server = local.server.lock().await;
    if let Some(server) = server.take() {
        server.stop().await;
    }
    Ok(program::remove(&folder(&app))?)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use cipi_core::network::ProxyUrl;

    #[test]
    fn a_disk_that_would_be_full_is_left_alone() {
        let gb = 1_000_000_000;
        assert!(room_for(Some(100 * gb), 18 * gb).is_ok());
        assert!(room_for(None, 18 * gb).is_ok());
        let why = room_for(Some(20 * gb), 18 * gb).unwrap_err().message;
        assert!(why.contains("26 GB") && why.contains("20 GB"), "{why}");
    }

    #[test]
    fn what_cipi_starts_goes_out_as_the_app_and_finds_itself() {
        let plain = way_out(&ResolvedProxy::off());
        assert_eq!(
            plain,
            [("NO_PROXY".to_owned(), "127.0.0.1,localhost".to_owned())]
        );
        let mut proxy = ResolvedProxy::off();
        proxy.http = ProxyUrl::parse("http://proxy.office:3128").ok();
        proxy.bypass = vec!["*.test".to_owned()];
        let out = way_out(&proxy);
        assert!(out[0].1.ends_with("localhost,*.test"), "{out:?}");
        assert!(out[1].1.starts_with("http://proxy.office:3128"), "{out:?}");
    }

    #[test]
    fn the_news_are_as_the_windows_read_them() {
        let at = Step {
            id: "gpt-oss:20b".into(),
            part: "model",
            done: 1,
            total: 2,
        };
        assert_eq!(
            serde_json::to_value(News::Going(at)).unwrap(),
            serde_json::json!({ "event": "going", "id": "gpt-oss:20b", "part": "model", "done": 1, "total": 2 })
        );
    }
}
