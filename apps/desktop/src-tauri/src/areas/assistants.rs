//! The coding assistants of the editor: Claude Code, Codex and Cursor.
//!
//! Cipi runs the program each of them publishes, as it is, signed in the way
//! its own `login` does it. A subscription stays between the user, that
//! program and its maker: Cipi never reads what the sign-in stores. An API key
//! is a secret of this computer, and is given only to the program it is for.
//!
//! A run is a process that says what it does as lines of JSON. They go to the
//! UI as they are, which knows how to read each program; answers to what it
//! asks come back the same way.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, Request};
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};

use super::{blocking, carried, local_ai, local_shell, mcp, site_env, Areas};
use crate::error::GuiError;

const SECRETS: &str = "sh.cipi.desktop.assistants";

/// How long a program may take to say who is signed in.
const ASK: Duration = Duration::from_secs(20);

/// How much of what a failed run complained about is kept.
const COMPLAINT: usize = 4_000;

/// Where what each run is given is, as long as it lasts.
const GIVEN: &str = "given";

/// An attachment longer than this is not taken.
const ATTACHMENT: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Agent {
    Claude,
    Codex,
    Cursor,
}

const AGENTS: [Agent; 3] = [Agent::Claude, Agent::Codex, Agent::Cursor];

/// Every variable that would make a program use a key instead of the sign-in
/// that was chosen, or think it runs inside another assistant.
const QUIET: [&str; 14] = [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CONFIG_DIR",
    "CLAUDECODE",
    "CLAUDE_CODE_ENTRYPOINT",
    "CODEX_API_KEY",
    "CODEX_HOME",
    "OPENAI_API_KEY",
    "CURSOR_API_KEY",
    "GROK_BUILD_API_KEY",
    "CURSOR_CONFIG_DIR",
    "CURSOR_DATA_DIR",
];

impl Agent {
    /// What its program is called: the first one found is the one run.
    fn programs(self) -> &'static [&'static str] {
        match self {
            Self::Claude => &["claude"],
            Self::Codex => &["codex"],
            Self::Cursor => &["cursor-agent", "agent"],
        }
    }

    /// The command its maker gives to install it.
    fn install(self) -> &'static str {
        match self {
            Self::Claude => "curl -fsSL https://claude.ai/install.sh | bash",
            Self::Codex => "npm install -g @openai/codex",
            Self::Cursor => "curl https://cursor.com/install -fsS | bash",
        }
    }

    fn status(self) -> &'static [&'static str] {
        match self {
            Self::Claude => &["auth", "status"],
            Self::Codex => &["login", "status"],
            Self::Cursor => &["status"],
        }
    }

    fn sign_in(self) -> &'static str {
        match self {
            Self::Claude => "auth login",
            Self::Codex | Self::Cursor => "login",
        }
    }

    fn sign_out(self) -> &'static str {
        match self {
            Self::Claude => "auth logout",
            Self::Codex | Self::Cursor => "logout",
        }
    }

    fn key_variable(self) -> &'static str {
        match self {
            Self::Claude => "ANTHROPIC_API_KEY",
            Self::Codex => "CODEX_API_KEY",
            Self::Cursor => "CURSOR_API_KEY",
        }
    }

    /// The variables that keep a second sign-in apart from the first.
    fn folder_variables(self) -> &'static [&'static str] {
        match self {
            Self::Claude => &["CLAUDE_CONFIG_DIR"],
            Self::Codex => &["CODEX_HOME"],
            Self::Cursor => &["CURSOR_CONFIG_DIR", "CURSOR_DATA_DIR"],
        }
    }

    /// Whether what its status command said means somebody is signed in. They
    /// answer in words or JSON, and not all of them with their exit code.
    fn signed_in(self, success: bool, said: &str) -> bool {
        if self == Self::Claude {
            return serde_json::from_str::<serde_json::Value>(said)
                .ok()
                .and_then(|v| v.get("loggedIn")?.as_bool())
                .unwrap_or(false);
        }
        let said = said.to_lowercase();
        success && !said.contains("not logged in") && said.contains("logged in")
    }

    /// Who is signed in, where the program says so.
    fn who(self, said: &str) -> Option<String> {
        let who = match self {
            Self::Claude => {
                let v: serde_json::Value = serde_json::from_str(said).ok()?;
                let text = |key: &str| v.get(key).and_then(|x| x.as_str()).map(str::to_owned);
                match (text("email"), text("subscriptionType")) {
                    (Some(email), Some(plan)) => format!("{email}, {plan}"),
                    (email, plan) => email.or(plan)?,
                }
            }
            Self::Codex => said
                .lines()
                .find_map(|l| l.split_once("Logged in using "))
                .map(|(_, how)| how.trim().to_owned())?,
            Self::Cursor => said
                .lines()
                .find_map(|l| l.split_once("Logged in as "))
                .map(|(_, who)| who.trim().to_owned())?,
        };
        Some(who).filter(|w| !w.is_empty())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Pays {
    /// A plan of the user, through the program's own sign-in.
    Subscription,
    /// A key that is billed by use.
    Key,
    /// Nobody: a model that runs on this computer.
    Local,
}

/// One way to use an assistant.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Account {
    id: String,
    agent: Agent,
    pays: Pays,
    name: String,
    /// The sign-in the program uses on its own, also in the user's terminal.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    usual: bool,
}

fn usual(agent: Agent) -> Account {
    Account {
        id: match agent {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Cursor => "cursor",
        }
        .to_owned(),
        agent,
        pays: Pays::Subscription,
        name: "My subscription".to_owned(),
        usual: true,
    }
}

/// The one that uses the models of this computer. Cursor has no way to.
fn on_this_computer(agent: Agent) -> Option<Account> {
    let id = match agent {
        Agent::Claude => "claude-local",
        Agent::Codex => "codex-local",
        Agent::Cursor => return None,
    };
    Some(Account {
        id: id.to_owned(),
        agent,
        pays: Pays::Local,
        name: "This computer".to_owned(),
        usual: true,
    })
}

#[derive(Default)]
pub struct Assistants {
    runs: Mutex<HashMap<String, Run>>,
}

struct Run {
    input: Arc<tokio::sync::Mutex<Option<ChildStdin>>>,
    group: Option<u32>,
}

fn locked<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

fn assistants(app: &AppHandle) -> State<'_, Assistants> {
    if app.try_state::<Assistants>().is_none() {
        app.manage(Assistants::default());
        // What a run was given goes when it ends, unless the app went first.
        let _ = std::fs::remove_dir_all(folder(app).join(GIVEN));
    }
    app.state::<Assistants>()
}

fn err(code: &str, message: impl Into<String>) -> GuiError {
    GuiError {
        code: code.to_owned(),
        message: message.into(),
    }
}

fn folder(app: &AppHandle) -> PathBuf {
    app.state::<Areas>().folder().join("assistants")
}

/// Writes a file only the user can read.
pub(super) fn put(path: &Path, bytes: &[u8]) -> Result<(), GuiError> {
    let failed = |e: std::io::Error| GuiError::internal(format!("{}: {e}", path.display()));
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(failed)?;
    }
    let part = path.with_extension("part");
    // One left by a stop halfway would keep the rights it has.
    let _ = std::fs::remove_file(&part);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options
        .open(&part)
        .and_then(|mut file| std::io::Write::write_all(&mut file, bytes))
        .map_err(failed)?;
    std::fs::rename(&part, path).map_err(failed)
}

fn accounts_in(folder: &Path) -> Vec<Account> {
    let saved: Vec<Account> = std::fs::read(folder.join("accounts.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let mut all: Vec<Account> = AGENTS
        .iter()
        .filter(|a| !saved.iter().any(|s| s.id == usual(**a).id))
        .map(|a| usual(*a))
        .collect();
    all.extend(saved.into_iter().filter(|a| a.pays != Pays::Local));
    all.extend(AGENTS.iter().filter_map(|a| on_this_computer(*a)));
    all.sort_by_key(|a| {
        let agent = AGENTS.iter().position(|x| *x == a.agent);
        (agent, a.pays == Pays::Local, !a.usual)
    });
    all
}

fn save_accounts(folder: &Path, accounts: &[Account]) -> Result<(), GuiError> {
    // The computer is always there, and a Cipi from before it would read none
    // of the accounts because of it.
    let kept: Vec<_> = accounts.iter().filter(|a| a.pays != Pays::Local).collect();
    let json = serde_json::to_vec_pretty(&kept).map_err(|e| GuiError::internal(e.to_string()))?;
    put(&folder.join("accounts.json"), &json)
}

fn account(folder: &Path, id: &str) -> Result<Account, GuiError> {
    accounts_in(folder)
        .into_iter()
        .find(|a| a.id == id)
        .ok_or_else(|| err("not_found", "That account was removed. Choose another one."))
}

/// What a program finds of `account` in its environment, besides a key.
fn folders(account: &Account, folder: &Path) -> Vec<(&'static str, String)> {
    if account.pays == Pays::Key || (account.usual && account.pays != Pays::Local) {
        return Vec::new();
    }
    let own = folder.join(&account.id).to_string_lossy().into_owned();
    account
        .agent
        .folder_variables()
        .iter()
        .map(|name| (*name, own.clone()))
        .collect()
}

fn program_on(path: &str, agent: Agent) -> Option<PathBuf> {
    agent.programs().iter().find_map(|name| {
        std::env::split_paths(path)
            .map(|dir| dir.join(name))
            .find(|file| file.is_file())
    })
}

async fn program(agent: Agent) -> Result<(PathBuf, String), GuiError> {
    let path = local_shell::login_path().await;
    let program = program_on(&path, agent).ok_or_else(|| {
        err(
            "not_installed",
            "This assistant is not installed on this computer.",
        )
    })?;
    Ok((program, path))
}

fn command(program: &Path, path: &str, account: &Account, folder: &Path) -> Command {
    let mut command = Command::new(program);
    for name in QUIET {
        command.env_remove(name);
    }
    command.env("PATH", path);
    command.envs(folders(account, folder));
    command.kill_on_drop(true);
    command
}

/// Runs a short command of a program and returns whether it went well and what
/// it said.
async fn answer(mut command: Command) -> Option<(bool, String)> {
    command.stdin(Stdio::null());
    let out = tokio::time::timeout(ASK, command.output())
        .await
        .ok()?
        .ok()?;
    let mut said = String::from_utf8_lossy(&out.stdout).into_owned();
    said.push('\n');
    said.push_str(&String::from_utf8_lossy(&out.stderr));
    Some((out.status.success(), said))
}

/// An assistant, and whether its program is here.
#[derive(Debug, Serialize)]
pub struct Installed {
    agent: Agent,
    version: Option<String>,
    installed: bool,
    install: &'static str,
}

/// An account, and whether it can be used now.
#[derive(Debug, Serialize)]
pub struct Ready {
    #[serde(flatten)]
    account: Account,
    ready: bool,
    who: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Overview {
    assistants: Vec<Installed>,
    accounts: Vec<Ready>,
}

fn version_in(said: &str) -> Option<String> {
    said.split(|c: char| c.is_whitespace() || c == '(')
        .find(|word| word.starts_with(|c: char| c.is_ascii_digit()) && word.contains('.'))
        .map(str::to_owned)
}

/// What is installed and who is signed in. Each program is asked, at once.
#[tauri::command]
pub async fn assistants_overview(app: AppHandle) -> Result<Overview, GuiError> {
    let folder = folder(&app);
    let path = local_shell::login_path().await;
    let (accounts, keys, models) = blocking({
        let (folder, secrets) = (folder.clone(), app.clone());
        move || {
            let accounts = accounts_in(&folder);
            let models = local_ai::able().len();
            let keyed = accounts.iter().any(|a| a.pays == Pays::Key);
            // Only someone who saved a key is asked to open the key store.
            let store = keyed.then(|| secrets.state::<Areas>().secrets());
            let keys: Vec<bool> = accounts
                .iter()
                .map(|a| {
                    a.pays == Pays::Key
                        && store
                            .as_ref()
                            .is_some_and(|s| matches!(s.get(SECRETS, &a.id), Ok(Some(_))))
                })
                .collect();
            Ok((accounts, keys, models))
        }
    })
    .await?;
    let installed = futures_util::future::join_all(AGENTS.iter().map(|agent| {
        let path = &path;
        async move {
            let program = program_on(path, *agent);
            let version = match &program {
                Some(program) => {
                    let mut ask = Command::new(program);
                    ask.arg("--version").env("PATH", path).kill_on_drop(true);
                    answer(ask).await.and_then(|(_, said)| version_in(&said))
                }
                None => None,
            };
            Installed {
                agent: *agent,
                version,
                installed: program.is_some(),
                install: agent.install(),
            }
        }
    }))
    .await;
    let accounts =
        futures_util::future::join_all(accounts.into_iter().zip(keys).map(|(account, key)| {
            let (path, folder) = (&path, &folder);
            async move {
                if account.pays == Pays::Key {
                    return Ready {
                        account,
                        ready: key,
                        who: None,
                    };
                }
                if account.pays == Pays::Local {
                    let who = match models {
                        0 => None,
                        1 => Some("One model".to_owned()),
                        more => Some(format!("{more} models")),
                    };
                    return Ready {
                        account,
                        ready: models > 0,
                        who,
                    };
                }
                let said = match program_on(path, account.agent) {
                    Some(program) => {
                        let mut ask = command(&program, path, &account, folder);
                        ask.args(account.agent.status());
                        answer(ask).await
                    }
                    None => None,
                };
                let ready = said
                    .as_ref()
                    .is_some_and(|(ok, said)| account.agent.signed_in(*ok, said.trim()));
                let who = said
                    .filter(|_| ready)
                    .and_then(|(_, said)| account.agent.who(said.trim()));
                Ready {
                    account,
                    ready,
                    who,
                }
            }
        }))
        .await;
    Ok(Overview {
        assistants: installed,
        accounts,
    })
}

/// Adds an account: with a key, which is kept in the secret store, or a
/// subscription, which is then signed in from a terminal.
#[tauri::command]
pub async fn assistant_account_add(
    app: AppHandle,
    agent: Agent,
    name: String,
    key: Option<String>,
) -> Result<Account, GuiError> {
    let folder = folder(&app);
    blocking(move || {
        let key = key.map(|k| k.trim().to_owned());
        if key
            .as_ref()
            .is_some_and(|k| k.len() < 8 || k.contains(char::is_whitespace))
        {
            return Err(err("invalid", "That does not look like an API key."));
        }
        let added = Account {
            id: cipi_vault::new_id(),
            agent,
            pays: if key.is_some() {
                Pays::Key
            } else {
                Pays::Subscription
            },
            name: name.trim().chars().take(60).collect(),
            usual: false,
        };
        if let Some(key) = key {
            app.state::<Areas>()
                .secrets()
                .set(SECRETS, &added.id, &key)
                .map_err(|e| GuiError::internal(e.to_string()))?;
        } else {
            std::fs::create_dir_all(folder.join(&added.id))
                .map_err(|e| GuiError::internal(e.to_string()))?;
        }
        let mut all: Vec<Account> = accounts_in(&folder);
        all.push(added.clone());
        save_accounts(&folder, &all)?;
        Ok(added)
    })
    .await
}

/// Forgets an account, with its key or the folder its sign-in was in.
#[tauri::command]
pub async fn assistant_account_remove(app: AppHandle, id: String) -> Result<(), GuiError> {
    let folder = folder(&app);
    blocking(move || {
        let gone = account(&folder, &id)?;
        if gone.usual {
            return Err(err(
                "invalid",
                "This is the sign-in the program uses in your terminal too. Sign it out instead.",
            ));
        }
        if gone.pays == Pays::Key {
            app.state::<Areas>()
                .secrets()
                .delete(SECRETS, &gone.id)
                .map_err(|e| GuiError::internal(e.to_string()))?;
        } else {
            let _ = std::fs::remove_dir_all(folder.join(&gone.id));
        }
        let all: Vec<Account> = accounts_in(&folder)
            .into_iter()
            .filter(|a| a.id != id)
            .collect();
        save_accounts(&folder, &all)
    })
    .await
}

/// A command for a terminal of the app.
#[derive(Debug, Serialize)]
pub struct Typed {
    run: String,
    env: HashMap<String, String>,
}

/// How to sign an account in or out. The program does it, in a terminal: it
/// opens the page of its maker and hears back from it.
#[tauri::command]
pub async fn assistant_sign(app: AppHandle, id: String, out: bool) -> Result<Typed, GuiError> {
    let folder = folder(&app);
    let account = blocking({
        let folder = folder.clone();
        move || account(&folder, &id)
    })
    .await?;
    let (program, _) = program(account.agent).await?;
    let what = if out {
        account.agent.sign_out()
    } else {
        account.agent.sign_in()
    };
    let program = program.to_string_lossy();
    let plain = program
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "/._-+".contains(c));
    let program = if plain {
        program.into_owned()
    } else {
        format!("'{}'", program.replace('\'', r"'\''"))
    };
    Ok(Typed {
        run: format!("{program} {what}"),
        env: folders(&account, &folder)
            .into_iter()
            .map(|(k, v)| (k.to_owned(), v))
            .collect(),
    })
}

/// The models of this computer, or those a Cursor account may use, as its
/// program lists them. The others have names that always mean their newest
/// models, which the UI knows.
#[tauri::command]
pub async fn assistant_models(app: AppHandle, id: String) -> Result<Vec<String>, GuiError> {
    let folder = folder(&app);
    let account = blocking({
        let folder = folder.clone();
        move || account(&folder, &id)
    })
    .await?;
    if account.pays == Pays::Local {
        return blocking(|| Ok(local_ai::able())).await;
    }
    if account.agent != Agent::Cursor {
        return Ok(Vec::new());
    }
    let (program, path) = program(account.agent).await?;
    let mut ask = command(&program, &path, &account, &folder);
    ask.arg("models");
    if let Some(key) = key_of(&app, &account).await? {
        ask.env(account.agent.key_variable(), key);
    }
    let (ok, said) = answer(ask)
        .await
        .ok_or_else(|| GuiError::internal("Cursor did not answer in time."))?;
    Ok(if ok { models_in(&said) } else { Vec::new() })
}

/// The names in a list such as `gpt-5 - GPT-5 (current)`.
fn models_in(said: &str) -> Vec<String> {
    said.lines()
        .filter_map(|line| line.trim().split_once(" - "))
        .map(|(name, _)| name.trim_start_matches(['*', '•', '-', ' ']).to_owned())
        .filter(|name| !name.is_empty() && !name.contains(char::is_whitespace))
        .collect()
}

async fn key_of(app: &AppHandle, account: &Account) -> Result<Option<String>, GuiError> {
    if account.pays != Pays::Key {
        return Ok(None);
    }
    let (app, id) = (app.clone(), account.id.clone());
    blocking(move || {
        app.state::<Areas>()
            .secrets()
            .get(SECRETS, &id)
            .map_err(|e| GuiError::internal(e.to_string()))?
            .map(Some)
            .ok_or_else(|| err("no_key", "The key of this account is gone. Add it again."))
    })
    .await
}

/// How much an assistant may do on its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Reads, thinks and proposes.
    Plan,
    /// Asks before it changes or runs anything.
    Ask,
    /// Changes files, asks for the rest.
    Edit,
    /// Goes to the end on its own.
    Auto,
}

/// A turn of a conversation.
#[derive(Debug, Clone, Deserialize)]
pub struct Turn {
    site: String,
    account: String,
    mode: Mode,
    model: Option<String>,
    effort: Option<String>,
    /// The conversation of the program to go on with.
    session: Option<String>,
    /// What the user wrote. Claude Code gets it as a line of JSON instead,
    /// from [`assistant_tell`].
    prompt: String,
    /// What the assistant should know about the site.
    #[serde(default)]
    context: String,
    /// Rules of Claude Code for what it may do without asking.
    #[serde(default)]
    allowed: Vec<String>,
    /// Pictures to look at, for the programs that take them as files.
    #[serde(default)]
    pictures: Vec<String>,
    /// For the agent of every project: only these, and whether it has the
    /// tools of Cipi.
    #[serde(default)]
    among: Vec<String>,
    #[serde(default)]
    cipi: bool,
}

/// Where a turn works, and with what.
#[derive(Debug, Default)]
struct Ground {
    root: PathBuf,
    shims: PathBuf,
    /// The other folders it may work in.
    reach: Vec<PathBuf>,
    /// The program that serves the tools of Cipi.
    cipi: Option<PathBuf>,
    /// The arguments that give it the MCP servers, or the settings for Codex.
    servers: Vec<String>,
    /// The model of this computer it works with.
    lent: Option<Lent>,
}

/// What an assistant has to know of a model of this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Lent {
    model: String,
    base: String,
    context: u32,
}

/// All a model on a desk gets to work with. With everything it has, Claude Code
/// gives it 20,000 tokens to read before the first word; with this, 5,000.
const FEW: &str = "--tools=Read,Edit,Write,Bash,Grep,Glob";

/// What would have Claude Code speak to somebody else, if the user has it in
/// their terminal.
const ELSEWHERE: [&str; 4] = [
    "ANTHROPIC_CUSTOM_HEADERS",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_FOUNDRY",
    "CLAUDE_CODE_USE_VERTEX",
];

/// What makes Claude Code speak to `lent`, and to nobody else.
fn to_claude(lent: &Lent) -> Vec<(&'static str, String)> {
    let mut all = vec![
        ("ANTHROPIC_BASE_URL", lent.base.clone()),
        // It wants one. Ollama does not look at it.
        ("ANTHROPIC_AUTH_TOKEN", "ollama".to_owned()),
        // It does not know the model, and would take it for a larger one.
        ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", lent.context.to_string()),
        (
            "CLAUDE_CODE_MAX_OUTPUT_TOKENS",
            (lent.context / 4).to_string(),
        ),
        // With it each message starts in another way, and the model reads the
        // whole conversation again instead of what is new.
        ("CLAUDE_CODE_ATTRIBUTION_HEADER", "0".to_owned()),
        ("CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS", "1".to_owned()),
        ("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1".to_owned()),
        // A long silence is a model that reads.
        ("API_TIMEOUT_MS", "3600000".to_owned()),
        ("CLAUDE_STREAM_IDLE_TIMEOUT_MS", "1800000".to_owned()),
    ];
    // Whatever it calls for, there is only one.
    for name in [
        "ANTHROPIC_DEFAULT_OPUS_MODEL",
        "ANTHROPIC_DEFAULT_SONNET_MODEL",
        "ANTHROPIC_DEFAULT_HAIKU_MODEL",
        "ANTHROPIC_DEFAULT_FABLE_MODEL",
        "CLAUDE_CODE_SUBAGENT_MODEL",
    ] {
        all.push((name, lent.model.clone()));
    }
    all
}

/// The same for Codex, as settings.
fn to_codex(lent: &Lent) -> Vec<String> {
    let of =
        |key: &str, value: serde_json::Value| format!("model_providers.cipi_local.{key}={value}");
    vec![
        "model_provider=\"cipi_local\"".to_owned(),
        of("name", serde_json::json!("This computer")),
        of("base_url", serde_json::json!(format!("{}/v1", lent.base))),
        of("wire_api", serde_json::json!("responses")),
        of("stream_idle_timeout_ms", serde_json::json!(1_800_000)),
        format!("model_context_window={}", lent.context),
        // It is a service of OpenAI.
        "web_search=\"disabled\"".to_owned(),
    ]
}

/// The name of Cipi among the tools of an assistant.
pub(super) const CIPI: &str = "cipi";

async fn ground(app: &AppHandle, turn: &Turn) -> Result<Ground, GuiError> {
    if turn.site != site_env::EVERYWHERE {
        let site = site_env::find(&turn.site).await?;
        return Ok(Ground {
            root: site.root().to_path_buf(),
            shims: site.shims(),
            ..Ground::default()
        });
    }
    let ground = Ground {
        root: app.state::<Areas>().folder().join("agent"),
        shims: site_env::shims()?,
        reach: site_env::everyone(&turn.among)
            .await?
            .into_iter()
            .map(|(_, root)| root)
            .collect(),
        cipi: turn
            .cipi
            .then(|| crate::daemon::resolve_binary("cipi-local"))
            .flatten(),
        ..Ground::default()
    };
    std::fs::create_dir_all(&ground.root).map_err(|e| GuiError::internal(e.to_string()))?;
    Ok(ground)
}

/// What a run is given in a folder of its own. It goes with the run: there are
/// secrets in it.
struct Given(PathBuf);

impl Drop for Given {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Puts the servers of `kit` in `ground`, in the way `account` takes them.
/// Returns the variables it needs.
fn give(
    account: &Account,
    folder: &Path,
    mode: Mode,
    kit: &mcp::Kit,
    ground: &mut Ground,
    given: &Given,
) -> Result<Vec<(String, String)>, GuiError> {
    let cipi = ground.cipi.as_deref();
    let mut variables = Vec::new();
    match account.agent {
        Agent::Claude => {
            ground.servers = mcp::to_claude(kit, cipi, mode, &given.0.join("mcp.json"))?;
        }
        Agent::Codex => {
            let home = folders(account, folder)
                .first()
                .map(|(_, own)| PathBuf::from(own))
                .or_else(|| Some(crate::daemon::home_dir()?.join(".codex")));
            let settings = home
                .and_then(|h| std::fs::read_to_string(h.join("config.toml")).ok())
                .unwrap_or_default();
            let has = cipi_mcp_client::CodexHas::read(&settings);
            (ground.servers, variables) = mcp::to_codex(kit, mode, &has);
        }
        Agent::Cursor => ground.servers = mcp::to_cursor(kit, cipi, mode, &given.0)?,
    }
    Ok(variables)
}

/// Whether it may change things without a yes each time.
pub(super) fn acts(mode: Mode) -> bool {
    matches!(mode, Mode::Edit | Mode::Auto)
}

/// The settings of Codex for the folders and the tools of `ground`.
fn codex_settings(mode: Mode, ground: &Ground) -> Vec<String> {
    let mut all = Vec::new();
    if acts(mode) && !ground.reach.is_empty() {
        let roots = serde_json::json!(ground.reach);
        all.push(format!("sandbox_workspace_write.writable_roots={roots}"));
    }
    if let Some(program) = &ground.cipi {
        let of = |key: &str, value: serde_json::Value| format!("mcp_servers.{CIPI}.{key}={value}");
        all.push(of("command", serde_json::json!(program)));
        all.push(of("args", serde_json::json!(["mcp"])));
        // It cannot ask: what it has is what it may use.
        all.push(of(
            "default_tools_approval_mode",
            serde_json::json!("approve"),
        ));
        if !acts(mode) {
            let look = serde_json::json!(cipi_mcp::read_only_tools());
            all.push(of("enabled_tools", look));
        }
    }
    all.extend(ground.servers.iter().cloned());
    all
}

/// Whether the program listens while it works, and so can ask.
fn listens(agent: Agent) -> bool {
    agent == Agent::Claude
}

fn given(text: Option<&String>) -> Option<&str> {
    text.map(|t| t.trim())
        .filter(|t| !t.is_empty() && !t.starts_with('-'))
}

/// The arguments of `turn`, and what is written to the program at the start.
fn arguments(
    agent: Agent,
    turn: &Turn,
    attachments: &Path,
    ground: &Ground,
) -> (Vec<String>, Option<String>) {
    let mut args: Vec<String> = Vec::new();
    let mut add = |list: &[&str]| args.extend(list.iter().map(|a| (*a).to_owned()));
    let lent = ground.lent.as_ref();
    let model = lent.map_or_else(|| given(turn.model.as_ref()), |l| Some(l.model.as_str()));
    // What it means is for its maker's models.
    let effort = given(turn.effort.as_ref()).filter(|_| lent.is_none());
    let session = given(turn.session.as_ref());
    // The others have no place for it, so it opens the conversation.
    let first = if session.is_none() && !turn.context.is_empty() {
        format!("{}\n\n{}", turn.context, turn.prompt)
    } else {
        turn.prompt.clone()
    };
    match agent {
        Agent::Claude => {
            add(&["-p", "--verbose", "--include-partial-messages"]);
            add(&[
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
            ]);
            add(&["--permission-prompt-tool", "stdio", "--permission-mode"]);
            add(&[match turn.mode {
                Mode::Plan => "plan",
                Mode::Ask => "default",
                Mode::Edit => "acceptEdits",
                // It is a model of Anthropic that looks at each step there.
                Mode::Auto if lent.is_some() => "acceptEdits",
                Mode::Auto => "auto",
            }]);
            if lent.is_some() {
                add(&[FEW]);
            }
            add(&["--add-dir", &attachments.to_string_lossy()]);
            for folder in &ground.reach {
                add(&["--add-dir", &folder.to_string_lossy()]);
            }
            for argument in &ground.servers {
                add(&[argument]);
            }
            if ground.cipi.is_some() {
                for tool in cipi_mcp::read_only_tools() {
                    add(&["--allowedTools", &format!("mcp__{CIPI}__{tool}")]);
                }
            }
            if let Some(model) = model {
                add(&["--model", model]);
            }
            if let Some(effort) = effort {
                add(&["--effort", effort]);
            }
            if !turn.context.is_empty() {
                add(&["--append-system-prompt", &turn.context]);
            }
            if let Some(session) = session {
                add(&["--resume", session]);
            }
            for rule in turn.allowed.iter().filter(|r| !r.starts_with('-')) {
                add(&["--allowedTools", rule]);
            }
            (args, None)
        }
        Agent::Codex => {
            add(&["exec", "--json", "--skip-git-repo-check", "--sandbox"]);
            // It cannot stop to ask, so what it may do is a sandbox. Even on
            // its own it stays in the folder: this is the user's computer.
            add(&[match turn.mode {
                Mode::Plan | Mode::Ask => "read-only",
                Mode::Edit | Mode::Auto => "workspace-write",
            }]);
            if turn.mode == Mode::Auto {
                add(&["-c", "sandbox_workspace_write.network_access=true"]);
            }
            if let Some(model) = model {
                add(&["--model", model]);
            }
            if let Some(effort) = effort {
                add(&["-c", &format!("model_reasoning_effort=\"{effort}\"")]);
            }
            for setting in lent.map(to_codex).unwrap_or_default() {
                add(&["-c", &setting]);
            }
            for setting in codex_settings(turn.mode, ground) {
                add(&["-c", &setting]);
            }
            for picture in &turn.pictures {
                add(&["--image", picture]);
            }
            if let Some(session) = session {
                add(&["resume", session]);
            }
            add(&["-"]);
            (args, Some(first))
        }
        Agent::Cursor => {
            add(&[
                "-p",
                "--output-format",
                "stream-json",
                "--stream-partial-output",
            ]);
            // The servers in the project's own file are not approved: the ones
            // the user said yes to are given with the others.
            add(&["--trust"]);
            for argument in &ground.servers {
                add(&[argument]);
            }
            match turn.mode {
                Mode::Plan => add(&["--mode", "plan"]),
                Mode::Ask => add(&["--mode", "ask"]),
                Mode::Edit => add(&["--force"]),
                Mode::Auto => add(&["--force", "--sandbox", "disabled"]),
            }
            if let Some(model) = model {
                add(&["--model", model]);
            }
            if let Some(session) = session {
                add(&["--resume", session]);
            }
            add(&["--", &first]);
            (args, None)
        }
    }
}

/// What a run says to the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Said {
    /// A line of the program, as it is.
    Line { line: String },
    /// The MCP servers it goes without, and why.
    Without { servers: Vec<mcp::Left> },
    /// It is over. `complaint` is what it wrote where programs write errors.
    End {
        status: Option<i32>,
        complaint: String,
    },
}

/// Starts a turn. Returns the run, to answer or stop it.
#[tauri::command]
pub async fn assistant_start(
    app: AppHandle,
    turn: Turn,
    output: Channel<Said>,
) -> Result<String, GuiError> {
    let folder = folder(&app);
    let account = blocking({
        let (folder, id) = (folder.clone(), turn.account.clone());
        move || account(&folder, &id)
    })
    .await?;
    let id = cipi_vault::new_id();
    let (program, path) = program(account.agent).await?;
    let mut ground = ground(&app, &turn).await?;
    let mut kit = mcp::kit(&app, &turn.site, &ground.root).await?;
    // Held until the run is over.
    let mut lent = None;
    if account.pays == Pays::Local {
        // What they can do would fill half of what it keeps in mind.
        kit.leave_out("A model on this computer has no room for its tools.");
        // Codex wants it to be there.
        std::fs::create_dir_all(folder.join(&account.id))
            .map_err(|e| GuiError::internal(e.to_string()))?;
        let model = local_ai::lend(&app, given(turn.model.as_ref())).await?;
        ground.lent = Some(Lent {
            model: model.model.clone(),
            base: model.base.clone(),
            context: model.context,
        });
        lent = Some(model);
    }
    let runs = assistants(&app);
    let given = Given(folder.join(GIVEN).join(&id));
    let variables = give(&account, &folder, turn.mode, &kit, &mut ground, &given)?;
    let attachments = attachments(&app, &turn.site);
    let (args, first) = arguments(account.agent, &turn, &attachments, &ground);

    // Cipi's php, composer and node first, then those of the user's terminal.
    let path = format!("{}:{path}", ground.shims.display());
    let mut command = command(&program, &path, &account, &folder);
    if let Some(key) = key_of(&app, &account).await? {
        command.env(account.agent.key_variable(), key);
    }
    command.envs(variables);
    if let Some(model) = &ground.lent {
        // It is on this computer: no proxy is on the way.
        let around = std::env::var("NO_PROXY").unwrap_or_default();
        command.env("NO_PROXY", format!("127.0.0.1,localhost,{around}"));
        for name in ELSEWHERE {
            command.env_remove(name);
        }
        if account.agent == Agent::Claude {
            command.envs(to_claude(model));
        }
    }
    // The sites of this computer have a certificate Node does not know.
    let authority = ground.shims.with_file_name("ca.cert.pem");
    if std::env::var_os("NODE_EXTRA_CA_CERTS").is_none() && authority.is_file() {
        command.env("NODE_EXTRA_CA_CERTS", authority);
    }
    let speaks = listens(account.agent) || first.is_some();
    command
        .args(args)
        .current_dir(&ground.root)
        .stdin(if speaks {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    command.process_group(0);
    let mut child = command
        .spawn()
        .map_err(|e| GuiError::internal(format!("The assistant did not start: {e}")))?;
    let mut input = child.stdin.take();
    if let (Some(first), Some(mut pipe)) = (first, input.take_if(|_| !listens(account.agent))) {
        let _ = pipe.write_all(first.as_bytes()).await;
    }
    let (Some(said), Some(complained)) = (child.stdout.take(), child.stderr.take()) else {
        return Err(GuiError::internal("The assistant did not start."));
    };
    if !kit.left.is_empty() {
        let _ = output.send(Said::Without { servers: kit.left });
    }
    let input = Arc::new(tokio::sync::Mutex::new(input));
    locked(&runs.runs).insert(
        id.clone(),
        Run {
            input,
            group: child.id(),
        },
    );
    let complaint = tauri::async_runtime::spawn(last_words(complained));
    tauri::async_runtime::spawn({
        let (id, app) = (id.clone(), app.clone());
        async move {
            let (_given, _lent) = (given, lent);
            let mut lines = BufReader::new(said).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if !line.trim().is_empty() && output.send(Said::Line { line }).is_err() {
                    break;
                }
            }
            let status = child.wait().await.ok().and_then(|s| s.code());
            locked(&assistants(&app).runs).remove(&id);
            let complaint = complaint.await.unwrap_or_default();
            let _ = output.send(Said::End { status, complaint });
        }
    });
    Ok(id)
}

/// The end of what a program complained about.
async fn last_words(mut from: impl tokio::io::AsyncRead + Unpin) -> String {
    let mut all: Vec<u8> = Vec::new();
    let mut buffer = [0_u8; 4096];
    while let Ok(count) = from.read(&mut buffer).await {
        let Some(new) = buffer.get(..count).filter(|n| !n.is_empty()) else {
            break;
        };
        all.extend_from_slice(new);
        if all.len() > 2 * COMPLAINT {
            all.drain(..all.len() - COMPLAINT);
        }
    }
    String::from_utf8_lossy(&all).trim().to_owned()
}

/// Gives a running program a line of JSON: a message, or the answer to what it
/// asked.
#[tauri::command]
pub async fn assistant_tell(
    app: AppHandle,
    run: String,
    line: serde_json::Value,
) -> Result<(), GuiError> {
    let over = || err("closed", "The assistant has finished already.");
    let input = locked(&assistants(&app).runs)
        .get(&run)
        .map(|r| Arc::clone(&r.input))
        .ok_or_else(over)?;
    let mut input = input.lock().await;
    let pipe = input.as_mut().ok_or_else(over)?;
    pipe.write_all(format!("{line}\n").as_bytes())
        .await
        .map_err(|_| over())?;
    pipe.flush().await.map_err(|_| over())
}

/// Lets a program that listens go: with nothing more to hear it ends by itself.
#[tauri::command]
pub async fn assistant_done(app: AppHandle, run: String) -> Result<(), GuiError> {
    let input = locked(&assistants(&app).runs)
        .get(&run)
        .map(|r| Arc::clone(&r.input));
    if let Some(input) = input {
        input.lock().await.take();
    }
    Ok(())
}

/// Stops a run, with every command it started.
#[tauri::command]
pub async fn assistant_stop(app: AppHandle, run: String) -> Result<(), GuiError> {
    let group = locked(&assistants(&app).runs)
        .get(&run)
        .and_then(|r| r.group);
    if let Some(group) = group {
        end_group(group);
    }
    Ok(())
}

#[cfg(unix)]
pub(super) fn end_group(group: u32) {
    use nix::sys::signal::{killpg, Signal};
    use nix::unistd::Pid;
    let Ok(group) = i32::try_from(group) else {
        return;
    };
    if group <= 1 {
        return;
    }
    let group = Pid::from_raw(group);
    let _ = killpg(group, Signal::SIGTERM);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(4)).await;
        let _ = killpg(group, Signal::SIGKILL);
    });
}

#[cfg(not(unix))]
pub(super) fn end_group(_: u32) {}

/// A name that is safe as a folder: a site's is already, an id is ours.
pub(super) fn plain(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || "-_.".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect::<String>()
        .trim_start_matches('.')
        .to_owned()
}

fn chats(app: &AppHandle, site: &str) -> PathBuf {
    app.state::<Areas>()
        .folder()
        .join("chats")
        .join(plain(site))
}

fn attachments(app: &AppHandle, site: &str) -> PathBuf {
    chats(app, site).join("files")
}

/// What the list of conversations shows, read from each of them.
#[derive(Debug, Serialize, Deserialize)]
pub struct Heading {
    id: String,
    title: String,
    agent: Agent,
    /// Milliseconds since 1970, as the UI counts.
    changed: f64,
}

#[tauri::command]
pub async fn assistant_chats(app: AppHandle, site: String) -> Result<Vec<Heading>, GuiError> {
    let folder = chats(&app, &site);
    blocking(move || {
        let Ok(files) = std::fs::read_dir(folder) else {
            return Ok(Vec::new());
        };
        let mut all: Vec<Heading> = files
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e == "json"))
            .filter_map(|f| serde_json::from_slice(&std::fs::read(f.path()).ok()?).ok())
            .collect();
        all.sort_by(|a, b| b.changed.total_cmp(&a.changed));
        Ok(all)
    })
    .await
}

#[tauri::command]
pub async fn assistant_chat(
    app: AppHandle,
    site: String,
    id: String,
) -> Result<serde_json::Value, GuiError> {
    let file = chats(&app, &site).join(format!("{}.json", plain(&id)));
    blocking(move || {
        std::fs::read(file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .ok_or_else(|| err("not_found", "That conversation is not there any more."))
    })
    .await
}

#[tauri::command]
pub async fn assistant_chat_save(
    app: AppHandle,
    site: String,
    id: String,
    chat: serde_json::Value,
) -> Result<(), GuiError> {
    let file = chats(&app, &site).join(format!("{}.json", plain(&id)));
    blocking(move || put(&file, chat.to_string().as_bytes())).await
}

#[tauri::command]
pub async fn assistant_chat_remove(
    app: AppHandle,
    site: String,
    id: String,
) -> Result<(), GuiError> {
    let (file, files) = (
        chats(&app, &site).join(format!("{}.json", plain(&id))),
        attachments(&app, &site).join(plain(&id)),
    );
    blocking(move || {
        let _ = std::fs::remove_dir_all(files);
        match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(GuiError::internal(e.to_string()))
            }
            _ => Ok(()),
        }
    })
    .await
}

#[derive(Deserialize)]
struct Attached {
    site: String,
    chat: String,
    name: String,
}

/// Keeps a file the user gave to a conversation, outside the site so that it
/// is never committed. Returns where it is.
#[tauri::command]
pub async fn assistant_attach(app: AppHandle, request: Request<'_>) -> Result<String, GuiError> {
    let (attached, bytes): (Attached, _) = carried(request.headers(), request.body(), "file")?;
    if bytes.len() > ATTACHMENT {
        return Err(err("too_big", "A file can be up to 32 MB."));
    }
    let name = Path::new(&attached.name)
        .file_name()
        .map(|n| plain(&n.to_string_lossy()))
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "file".to_owned());
    let short: String = cipi_vault::new_id().chars().take(6).collect();
    let file = attachments(&app, &attached.site)
        .join(plain(&attached.chat))
        .join(format!("{short}-{name}"));
    blocking(move || {
        put(&file, &bytes)?;
        Ok(file.to_string_lossy().into_owned())
    })
    .await
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::indexing_slicing)]
    use super::*;

    fn turn(mode: Mode) -> Turn {
        Turn {
            site: "shop".into(),
            account: "claude".into(),
            mode,
            model: None,
            effort: None,
            session: None,
            prompt: "--force it".into(),
            context: "A Laravel site.".into(),
            allowed: Vec::new(),
            pictures: Vec::new(),
            among: Vec::new(),
            cipi: false,
        }
    }

    fn everywhere() -> Ground {
        Ground {
            reach: vec!["/s/shop".into(), "/s/my blog".into()],
            cipi: Some("/opt/cipi-local".into()),
            ..Ground::default()
        }
    }

    #[test]
    fn the_agent_of_every_project_reaches_them_and_cipi() {
        let line = |agent, mode| {
            let (args, _) = arguments(agent, &turn(mode), Path::new("/f"), &everywhere());
            args
        };
        let claude = line(Agent::Claude, Mode::Ask);
        assert!(claude.windows(2).any(|w| w == ["--add-dir", "/s/my blog"]));
        // What changes something is asked for.
        assert!(claude.contains(&"mcp__cipi__list_sites".to_owned()));
        assert!(!claude.contains(&"mcp__cipi__create_site".to_owned()));

        let looks = line(Agent::Codex, Mode::Ask).join("\n");
        assert!(looks.contains("mcp_servers.cipi.enabled_tools=[\"list_sites\""));
        assert!(!looks.contains("create_site") && !looks.contains("writable_roots"));
        let acts = line(Agent::Codex, Mode::Edit).join("\n");
        assert!(acts.contains(r#"writable_roots=["/s/shop","/s/my blog"]"#));
        assert!(!acts.contains("enabled_tools"));
    }

    #[test]
    fn claude_asks_through_the_app() {
        let more = Turn {
            model: Some("sonnet".into()),
            session: Some("abc".into()),
            allowed: vec!["Bash(npm run build:*)".into(), "--bad".into()],
            ..turn(Mode::Edit)
        };
        let (args, first) = arguments(
            Agent::Claude,
            &more,
            Path::new("/files"),
            &Ground::default(),
        );
        let line = args.join(" ");
        assert!(line.contains("--permission-prompt-tool stdio --permission-mode acceptEdits"));
        assert!(line.contains("--model sonnet") && line.contains("--resume abc"));
        assert!(line.contains("--allowedTools Bash(npm run build:*)") && !line.contains("--bad"));
        assert!(line.contains("--add-dir /files"));
        assert_eq!(first, None);
        assert!(!line.contains("--force it"));
    }

    #[test]
    fn codex_never_leaves_its_sandbox() {
        for (mode, sandbox) in [
            (Mode::Plan, "read-only"),
            (Mode::Ask, "read-only"),
            (Mode::Edit, "workspace-write"),
            (Mode::Auto, "workspace-write"),
        ] {
            let (args, first) = arguments(
                Agent::Codex,
                &turn(mode),
                Path::new("/f"),
                &Ground::default(),
            );
            assert_eq!(args[4], sandbox);
            assert_eq!(args.last().unwrap(), "-");
            assert_eq!(first.unwrap(), "A Laravel site.\n\n--force it");
        }
        let again = Turn {
            session: Some("t1".into()),
            effort: Some("high".into()),
            ..turn(Mode::Edit)
        };
        let (args, first) = arguments(Agent::Codex, &again, Path::new("/f"), &Ground::default());
        assert!(args
            .join(" ")
            .ends_with("-c model_reasoning_effort=\"high\" resume t1 -"));
        assert_eq!(first.unwrap(), "--force it");
    }

    /// A model of this computer, lent to an assistant.
    fn lent() -> Ground {
        Ground {
            lent: Some(Lent {
                model: "gpt-oss:20b".into(),
                base: "http://127.0.0.1:4100".into(),
                context: 65_536,
            }),
            ..Ground::default()
        }
    }

    #[test]
    fn a_model_of_this_computer_gets_few_tools_and_no_autopilot() {
        let asked = Turn {
            model: Some("opus".into()),
            effort: Some("high".into()),
            ..turn(Mode::Auto)
        };
        let (args, _) = arguments(Agent::Claude, &asked, Path::new("/f"), &lent());
        let line = args.join(" ");
        assert!(
            line.contains("--permission-mode acceptEdits") && line.contains(FEW),
            "{line}"
        );
        assert!(
            line.contains("--model gpt-oss:20b") && !line.contains("opus"),
            "{line}"
        );
        assert!(!line.contains("effort"), "{line}");
        let env: HashMap<_, _> = to_claude(&lent().lent.unwrap()).into_iter().collect();
        assert_eq!(env["ANTHROPIC_BASE_URL"], "http://127.0.0.1:4100");
        assert_eq!(env["ANTHROPIC_DEFAULT_HAIKU_MODEL"], "gpt-oss:20b");
        assert_eq!(env["CLAUDE_CODE_MAX_CONTEXT_TOKENS"], "65536");
    }

    #[test]
    fn codex_speaks_to_this_computer() {
        let (args, _) = arguments(Agent::Codex, &turn(Mode::Edit), Path::new("/f"), &lent());
        let has = |setting: &str| args.windows(2).any(|w| w[0] == "-c" && w[1] == setting);
        assert!(has("model_provider=\"cipi_local\""), "{args:?}");
        assert!(has(
            "model_providers.cipi_local.base_url=\"http://127.0.0.1:4100/v1\""
        ));
        assert!(has("model_context_window=65536"));
        assert!(args.windows(2).any(|w| w == ["--model", "gpt-oss:20b"]));
    }

    #[test]
    fn what_is_written_to_cursor_is_never_an_option() {
        let (args, _) = arguments(
            Agent::Cursor,
            &turn(Mode::Ask),
            Path::new("/f"),
            &Ground::default(),
        );
        assert!(args.join(" ").contains("--mode ask -- "));
        assert!(!args.iter().any(|a| a == "--force"));
        let bad = Turn {
            model: Some("--yolo".into()),
            ..turn(Mode::Plan)
        };
        assert!(
            !arguments(Agent::Cursor, &bad, Path::new("/f"), &Ground::default())
                .0
                .contains(&"--yolo".to_owned())
        );
    }

    #[test]
    fn knows_who_is_signed_in() {
        let claude = r#"{"loggedIn": true, "email": "a@b.c", "subscriptionType": "max"}"#;
        assert!(Agent::Claude.signed_in(true, claude));
        assert_eq!(Agent::Claude.who(claude).unwrap(), "a@b.c, max");
        assert!(!Agent::Claude.signed_in(true, r#"{"loggedIn": false}"#));
        assert!(!Agent::Claude.signed_in(true, "?"));
        let codex = "Logged in using ChatGPT";
        assert!(Agent::Codex.signed_in(true, codex));
        assert_eq!(Agent::Codex.who(codex).unwrap(), "ChatGPT");
        assert!(!Agent::Codex.signed_in(false, "Not logged in"));
        // It says so and still ends well.
        assert!(!Agent::Cursor.signed_in(true, "Not logged in"));
        assert_eq!(Agent::Cursor.who("✓ Logged in as a@b.c").unwrap(), "a@b.c");
    }

    #[test]
    fn reads_versions_and_models() {
        assert_eq!(version_in("2.1.358 (Claude Code)").unwrap(), "2.1.358");
        assert_eq!(version_in("codex-cli 0.169.1").unwrap(), "0.169.1");
        assert_eq!(
            models_in(
                "Available models\n\nauto - Auto (current)\n  gpt-5 - GPT-5\n\nTip: use --model"
            ),
            ["auto", "gpt-5"]
        );
    }

    #[test]
    fn a_second_subscription_has_a_folder_of_its_own() {
        let first = usual(Agent::Codex);
        assert!(folders(&first, Path::new("/a")).is_empty());
        let second = Account {
            id: "x1".into(),
            usual: false,
            ..first
        };
        assert_eq!(
            folders(&second, Path::new("/a")),
            [("CODEX_HOME", "/a/x1".to_owned())]
        );
    }

    #[test]
    fn accounts_start_with_the_three_programs() {
        let at = std::env::temp_dir().join(format!("cipi-assistants-{}", std::process::id()));
        let ids = |all: Vec<Account>| all.into_iter().map(|a| a.id).collect::<Vec<_>>();
        assert_eq!(
            ids(accounts_in(&at)),
            ["claude", "claude-local", "codex", "codex-local", "cursor"]
        );
        let mut all = accounts_in(&at);
        all.push(Account {
            id: "k".into(),
            agent: Agent::Claude,
            pays: Pays::Key,
            name: "Work".into(),
            usual: false,
        });
        save_accounts(&at, &all).unwrap();
        let kept = std::fs::read_to_string(at.join("accounts.json")).unwrap();
        assert!(!kept.contains("local"), "{kept}");
        assert_eq!(
            ids(accounts_in(&at)),
            [
                "claude",
                "k",
                "claude-local",
                "codex",
                "codex-local",
                "cursor"
            ]
        );
        std::fs::remove_dir_all(at).unwrap();
    }

    #[test]
    fn names_cannot_leave_their_folder() {
        assert_eq!(plain("../../etc"), "_.._etc");
        assert_eq!(plain("my shop.png"), "my_shop.png");
    }
}
