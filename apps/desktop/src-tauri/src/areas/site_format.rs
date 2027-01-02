//! Lays out a piece of code the way its language or its project wants it:
//! `gofmt` for Go, `rustfmt` for Rust, Pint for PHP, Prettier for what a
//! browser reads, and others. Cipi has none of its own: it finds the one of
//! the project, and after it the one of the computer.
//!
//! A text comes in and a text goes out, so that the editor can take it back
//! as anything else that is written. No file of the site is touched.

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use super::site_code::Mistake;
use super::site_env::{self, SiteEnv};
use crate::error::GuiError;

const LIMIT: Duration = Duration::from_secs(40);
/// Longer than this is not code somebody lays out.
const LONGEST: usize = 4_000_000;

/// Where a tool comes from in a project.
#[derive(Clone, Copy, PartialEq, Eq)]
enum From {
    /// `vendor/bin`, run with the PHP of the site.
    Composer,
    /// `node_modules/.bin`.
    Npm,
    /// The folder of the environment of Python.
    Venv,
    /// Only the computer has it.
    Computer,
}

struct Tool {
    id: &'static str,
    name: &'static str,
    from: From,
    languages: &'static [&'static str],
    /// The files with what the project wants of it.
    configs: &'static [&'static str],
    install: &'static str,
}

const BROWSER: &[&str] = &[
    "javascript",
    "typescript",
    "vue",
    "css",
    "html",
    "json",
    "yaml",
    "markdown",
    "blade",
    "twig",
];

/// For each language the first one found is used, in this order.
const TOOLS: &[Tool] = &[
    Tool {
        id: "goimports",
        name: "goimports",
        from: From::Computer,
        languages: &["go"],
        configs: &[],
        install: "go install golang.org/x/tools/cmd/goimports@latest",
    },
    Tool {
        id: "gofmt",
        name: "gofmt",
        from: From::Computer,
        languages: &["go"],
        configs: &[],
        install: "",
    },
    Tool {
        id: "gofumpt",
        name: "gofumpt",
        from: From::Computer,
        languages: &["go"],
        configs: &[],
        install: "go install mvdan.cc/gofumpt@latest",
    },
    Tool {
        id: "rustfmt",
        name: "rustfmt",
        from: From::Computer,
        languages: &["rust"],
        configs: &["rustfmt.toml", ".rustfmt.toml"],
        install: "rustup component add rustfmt",
    },
    Tool {
        id: "pint",
        name: "Laravel Pint",
        from: From::Composer,
        languages: &["php"],
        configs: &["pint.json"],
        install: "composer require laravel/pint --dev",
    },
    Tool {
        id: "php-cs-fixer",
        name: "PHP CS Fixer",
        from: From::Composer,
        languages: &["php"],
        configs: &[".php-cs-fixer.php", ".php-cs-fixer.dist.php"],
        install: "composer require friendsofphp/php-cs-fixer --dev",
    },
    Tool {
        id: "phpcbf",
        name: "PHP CodeSniffer",
        from: From::Composer,
        languages: &["php"],
        configs: &[
            ".phpcs.xml",
            "phpcs.xml",
            ".phpcs.xml.dist",
            "phpcs.xml.dist",
        ],
        install: "composer require squizlabs/php_codesniffer --dev",
    },
    Tool {
        id: "twig-cs-fixer",
        name: "Twig CS Fixer",
        from: From::Composer,
        languages: &["twig"],
        configs: &[".twig-cs-fixer.php", ".twig-cs-fixer.dist.php"],
        install: "composer require vincentlanglet/twig-cs-fixer --dev",
    },
    Tool {
        id: "biome",
        name: "Biome",
        from: From::Npm,
        languages: &["javascript", "typescript", "css", "json"],
        configs: &["biome.json", "biome.jsonc"],
        install: "npm install --save-dev @biomejs/biome",
    },
    Tool {
        id: "prettier",
        name: "Prettier",
        from: From::Npm,
        languages: BROWSER,
        configs: &[
            ".prettierrc",
            ".prettierrc.json",
            ".prettierrc.yml",
            ".prettierrc.yaml",
            ".prettierrc.js",
            ".prettierrc.mjs",
            ".prettierrc.cjs",
            ".prettierrc.toml",
            "prettier.config.js",
            "prettier.config.mjs",
            "prettier.config.cjs",
            "prettier.config.ts",
        ],
        install: "npm install --save-dev prettier",
    },
    Tool {
        id: "ruff",
        name: "Ruff",
        from: From::Venv,
        languages: &["python"],
        configs: &["ruff.toml", ".ruff.toml", "pyproject.toml"],
        install: "pip install ruff",
    },
    Tool {
        id: "black",
        name: "Black",
        from: From::Venv,
        languages: &["python"],
        configs: &["pyproject.toml"],
        install: "pip install black",
    },
    Tool {
        id: "rubocop",
        name: "RuboCop",
        from: From::Computer,
        languages: &["ruby"],
        configs: &[".rubocop.yml"],
        install: "gem install rubocop",
    },
    Tool {
        id: "standardrb",
        name: "Standard Ruby",
        from: From::Computer,
        languages: &["ruby"],
        configs: &[".standard.yml"],
        install: "gem install standard",
    },
    Tool {
        id: "google-java-format",
        name: "google-java-format",
        from: From::Computer,
        languages: &["java"],
        configs: &[],
        install: "brew install google-java-format",
    },
    Tool {
        id: "shfmt",
        name: "shfmt",
        from: From::Computer,
        languages: &["shell"],
        configs: &[],
        install: "go install mvdan.cc/sh/v3/cmd/shfmt@latest",
    },
];

/// What the user wants, where the project does not say.
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct How {
    /// The id of a tool. Empty for the first one found.
    tool: String,
    /// How long a line can be.
    width: Option<u16>,
    /// How many spaces an indent is.
    size: Option<u8>,
    tabs: Option<bool>,
    single_quotes: Option<bool>,
    semicolons: Option<bool>,
    /// The set of rules for PHP.
    preset: String,
}

#[derive(Debug, Serialize)]
pub struct Formatted {
    tool: &'static str,
    /// The text, laid out. None when it cannot be read as code.
    text: Option<String>,
    /// Why, when the tool says where.
    mistake: Option<Mistake>,
}

/// A tool, and whether it is there.
#[derive(Debug, Serialize)]
pub struct Found {
    id: &'static str,
    name: &'static str,
    languages: &'static [&'static str],
    /// `project`, `computer`, or nothing when it is missing.
    place: Option<&'static str>,
    /// The file of the project with what it wants.
    config: Option<String>,
    install: &'static str,
}

/// Where the tools are looked for.
struct Ground {
    root: Option<PathBuf>,
    path: OsString,
    home: Option<PathBuf>,
}

impl Ground {
    fn of(site: Option<&SiteEnv>) -> Self {
        Self {
            root: site.map(|s| s.root().to_path_buf()),
            path: site.map_or_else(
                || std::env::var_os("PATH").unwrap_or_default(),
                SiteEnv::path,
            ),
            home: std::env::var_os("HOME").map(PathBuf::from),
        }
    }

    /// The program of a tool, and whether the project has it.
    fn program(&self, tool: &Tool) -> Option<(PathBuf, &'static str)> {
        let own: &[&str] = match tool.from {
            From::Composer => &["vendor/bin"],
            From::Npm => &["node_modules/.bin"],
            From::Venv => &[".venv/bin", "venv/bin"],
            From::Computer => &[],
        };
        let in_project = self.root.as_ref().and_then(|root| {
            own.iter()
                .map(|f| root.join(f).join(tool.id))
                .find(|p| p.is_file())
        });
        if let Some(found) = in_project {
            return Some((found, "project"));
        }
        if tool.from == From::Composer {
            // It runs with the PHP of a site and with what its project has.
            return None;
        }
        self.folders()
            .map(|f| f.join(tool.id))
            .find(|p| p.is_file())
            .map(|p| (p, "computer"))
    }

    /// An app that is not started from a terminal has a short `PATH`, without
    /// the folders where these are put.
    fn folders(&self) -> impl Iterator<Item = PathBuf> + '_ {
        const AT_HOME: [&str; 6] = [
            "go/bin",
            ".cargo/bin",
            ".local/bin",
            ".rbenv/shims",
            ".asdf/shims",
            ".local/share/mise/shims",
        ];
        let usual = ["/usr/local/go/bin", "/opt/homebrew/bin", "/usr/local/bin"];
        std::env::split_paths(&self.path)
            .filter(|p| p.is_absolute())
            .chain(
                self.home
                    .iter()
                    .flat_map(|h| AT_HOME.iter().map(move |f| h.join(f))),
            )
            .chain(usual.into_iter().map(PathBuf::from))
    }

    /// The file with what the project wants of a tool, from the folder of the
    /// code up to the one of the project.
    fn config(&self, tool: &Tool, file: Option<&Path>) -> Option<String> {
        let root = self.root.as_deref()?;
        let start = file.and_then(Path::parent).unwrap_or(root);
        start
            .ancestors()
            .take_while(|f| f.starts_with(root))
            .find_map(|folder| {
                tool.configs
                    .iter()
                    .find(|c| says(tool, &folder.join(c)))
                    .map(|c| {
                        let at = folder.join(c);
                        at.strip_prefix(root)
                            .unwrap_or(&at)
                            .to_string_lossy()
                            .into_owned()
                    })
            })
    }
}

/// `pyproject.toml` is of many: it counts when it names the tool.
fn says(tool: &Tool, at: &Path) -> bool {
    if at.file_name() == Some(OsStr::new("pyproject.toml")) {
        return std::fs::read_to_string(at)
            .is_ok_and(|t| t.contains(&format!("[tool.{}", tool.id)));
    }
    at.is_file()
}

/// The language of a file, in the words of [`TOOLS`].
fn language(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    if name.ends_with(".blade.php") {
        return Some("blade");
    }
    Some(match name.rsplit_once('.')?.1 {
        "php" | "phtml" => "php",
        "go" => "go",
        "rs" => "rust",
        "js" | "mjs" | "cjs" | "jsx" => "javascript",
        "ts" | "mts" | "cts" | "tsx" => "typescript",
        "vue" | "svelte" => "vue",
        "css" | "scss" | "less" => "css",
        "html" | "htm" => "html",
        "json" | "jsonc" | "webmanifest" => "json",
        "yml" | "yaml" => "yaml",
        "md" | "mdx" | "markdown" => "markdown",
        "twig" => "twig",
        "py" | "pyi" => "python",
        "rb" | "rake" => "ruby",
        "java" => "java",
        "sh" | "bash" => "shell",
        _ => return None,
    })
}

/// The edition of the package a Rust file is in: without it `rustfmt` reads
/// the code as the one of 2015.
fn edition(file: &Path, root: &Path) -> String {
    file.ancestors()
        .skip(1)
        .take_while(|f| f.starts_with(root))
        .find_map(|f| {
            let text = std::fs::read_to_string(f.join("Cargo.toml")).ok()?;
            text.lines().find_map(|l| {
                let (key, value) = l.split_once('=')?;
                (key.trim() == "edition").then(|| value.trim().trim_matches('"').to_owned())
            })
        })
        .filter(|e| e.len() == 4 && e.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or_else(|| "2024".to_owned())
}

/// What a tool is asked. `file` is where the text is from, `copy` a file that
/// has it, for the tools that only change files.
fn arguments(
    tool: &Tool,
    how: &How,
    config: Option<&str>,
    root: &Path,
    file: &Path,
    copy: &Path,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = Vec::new();
    let mut add = |a: &str| args.push(a.into());
    // What the project says comes first.
    let free = config.is_none();
    let size = how.size.map(|s| s.clamp(1, 16));
    let width = how.width.map(|w| w.clamp(40, 400));
    match tool.id {
        "gofmt" => add("-s"),
        "goimports" => add("-srcdir"),
        "rustfmt" => {
            add("--emit");
            add("stdout");
            add("--quiet");
            add("--edition");
            add(&edition(file, root));
            if free {
                let mut wants = Vec::new();
                if let Some(w) = width {
                    wants.push(format!("max_width={w}"));
                }
                if let Some(s) = size {
                    wants.push(format!("tab_spaces={s}"));
                }
                if let Some(t) = how.tabs {
                    wants.push(format!("hard_tabs={t}"));
                }
                if !wants.is_empty() {
                    add("--config");
                    add(&wants.join(","));
                }
            }
        }
        "pint" => {
            if free && !how.preset.is_empty() {
                add(&format!("--preset={}", how.preset.trim_start_matches('@')));
            }
        }
        "php-cs-fixer" => {
            for a in ["fix", "--using-cache=no", "--path-mode=override"] {
                add(a);
            }
            if free && !how.preset.is_empty() {
                add(&format!("--rules={}", how.preset));
            }
        }
        "phpcbf" => {
            add("-q");
            if free && !how.preset.is_empty() {
                add(&format!("--standard={}", how.preset));
            }
            add(&format!("--stdin-path={}", file.display()));
            add("-");
        }
        "twig-cs-fixer" => {
            add("lint");
            add("--fix");
            add("--no-cache");
        }
        "biome" => {
            add("format");
            if free {
                if let Some(t) = how.tabs {
                    add(&format!(
                        "--indent-style={}",
                        if t { "tab" } else { "space" }
                    ));
                }
                if let Some(s) = size {
                    add(&format!("--indent-width={s}"));
                }
                if let Some(w) = width {
                    add(&format!("--line-width={w}"));
                }
            }
            add(&format!("--stdin-file-path={}", file.display()));
        }
        "prettier" => {
            add("--stdin-filepath");
            args.push(file.into());
            let mut add = |a: &str| args.push(a.into());
            if free {
                if let Some(t) = how.tabs {
                    add(if t { "--use-tabs" } else { "--no-use-tabs" });
                }
                if let Some(s) = size {
                    add(&format!("--tab-width={s}"));
                }
                if let Some(w) = width {
                    add(&format!("--print-width={w}"));
                }
                if let Some(q) = how.single_quotes {
                    add(if q {
                        "--single-quote"
                    } else {
                        "--no-single-quote"
                    });
                }
                if let Some(s) = how.semicolons {
                    add(if s { "--semi" } else { "--no-semi" });
                }
            }
        }
        "ruff" => {
            add("format");
            if let Some(w) = width.filter(|_| free) {
                add(&format!("--line-length={w}"));
            }
            add(&format!("--stdin-filename={}", file.display()));
            add("-");
        }
        "black" => {
            add("--quiet");
            if let Some(w) = width.filter(|_| free) {
                add(&format!("--line-length={w}"));
            }
            add(&format!("--stdin-filename={}", file.display()));
            add("-");
        }
        "rubocop" | "standardrb" => {
            add(if tool.id == "rubocop" {
                "--autocorrect"
            } else {
                "--fix"
            });
            add("--stderr");
            add("--stdin");
            args.push(file.into());
        }
        "google-java-format" => add("-"),
        "shfmt" => {
            // Nothing said is a tab.
            let spaces = if how.tabs == Some(false) {
                size.unwrap_or(4)
            } else {
                0
            };
            add(&format!("-i={spaces}"));
            add(&format!("--filename={}", file.display()));
        }
        _ => {}
    }
    match tool.id {
        "goimports" => args.push(file.into()),
        _ if on_files(tool) => args.push(copy.into()),
        _ => {}
    }
    args
}

/// These only change files: they are given a copy.
fn on_files(tool: &Tool) -> bool {
    matches!(tool.id, "pint" | "php-cs-fixer" | "twig-cs-fixer")
}

/// What a tool complains of, with where: `<standard input>:12:5: expected`,
/// `Unexpected token (12:5)`, `… on line 12`.
fn slip(said: &str) -> Option<Mistake> {
    let plain = without_colors(said);
    let mut before = "";
    for line in plain.lines() {
        if let Some((line_no, start, end)) = place(line) {
            let after = line
                .get(end..)
                .unwrap_or("")
                .trim_start_matches([')', ':', ' ']);
            let ahead = line.get(..start).unwrap_or("").trim_end_matches(['(', ' ']);
            let message = if after.len() > 3 {
                after
            } else if line.get(start..=start) == Some("(") {
                ahead.rsplit(": ").next().unwrap_or(ahead)
            } else {
                before
            };
            let message = message.trim_start_matches("error: ").trim();
            return Some(Mistake::new(
                line_no,
                if message.is_empty() {
                    "This cannot be read."
                } else {
                    message
                },
            ));
        }
        let numbered = line.rsplit_once(" on line ").and_then(|(message, number)| {
            let digits = number.bytes().take_while(u8::is_ascii_digit).count();
            let number = number.get(..digits)?.parse().ok()?;
            Some((message, number))
        });
        if let Some((message, number)) = numbered {
            let message = message.rsplit_once(": ").map_or(message, |(_, m)| m);
            return Some(Mistake::new(number, &message.trim().replace("\\\"", "\"")));
        }
        if !line.trim().is_empty() {
            before = line.trim();
        }
    }
    None
}

/// A `12:5` in a line: the 12, and the bytes from the sign before it to the
/// end of it.
fn place(line: &str) -> Option<(usize, usize, usize)> {
    let bytes = line.as_bytes();
    let digits = |from: usize| {
        bytes
            .get(from..)
            .unwrap_or_default()
            .iter()
            .take_while(|b| b.is_ascii_digit())
            .count()
    };
    for (at, sign) in bytes.iter().enumerate() {
        if *sign != b':' && *sign != b'(' {
            continue;
        }
        let first = digits(at + 1);
        let colon = at + 1 + first;
        if first == 0 || bytes.get(colon) != Some(&b':') {
            continue;
        }
        let second = digits(colon + 1);
        if second > 0 {
            let number = line.get(at + 1..colon)?.parse().ok()?;
            return Some((number, at, colon + 1 + second));
        }
    }
    None
}

fn without_colors(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            out.push(c);
            continue;
        }
        for c in chars.by_ref() {
            if c.is_ascii_alphabetic() {
                break;
            }
        }
    }
    out
}

fn io(e: std::io::Error) -> GuiError {
    GuiError::internal(e.to_string())
}

fn no_tool(language: Option<&str>) -> GuiError {
    let first = language.and_then(|l| TOOLS.iter().find(|t| t.languages.contains(&l)));
    GuiError {
        code: "no_tool".to_owned(),
        message: match (language, first) {
            (Some("go"), _) => "There is no gofmt on this computer. It comes with Go, which you can install from Tools.".to_owned(),
            (_, Some(t)) => format!(
                "Nothing here lays out this kind of file. Add {} with: {}",
                t.name, t.install
            ),
            _ => "Nothing lays out this kind of file.".to_owned(),
        },
    }
}

/// Lays out `text`, which is in the editor as the file `path`.
#[tauri::command]
pub async fn site_file_format(
    site: String,
    path: String,
    text: String,
    how: Option<How>,
) -> Result<Formatted, GuiError> {
    let site = site_env::find(&site).await?;
    let file = site.inside(&path)?;
    let ground = Ground::of(Some(&site));
    // `inside` follows links, and so must what is compared with it.
    let root = site.root().canonicalize().map_err(io)?;
    let how = how.unwrap_or_default();
    format(&ground, &root, &file, &path, text, &how, |program, php| {
        if php {
            site.php_command([program.as_os_str()])
        } else {
            Ok(site.command(program))
        }
    })
    .await
}

async fn format(
    ground: &Ground,
    root: &Path,
    file: &Path,
    path: &str,
    text: String,
    how: &How,
    start: impl FnOnce(&Path, bool) -> Result<Command, GuiError>,
) -> Result<Formatted, GuiError> {
    let language = language(path);
    let wanted = |t: &&Tool| language.is_some_and(|l| t.languages.contains(&l));
    let found = TOOLS
        .iter()
        .filter(wanted)
        .filter(|t| how.tool.is_empty() || t.id == how.tool)
        // Asked for by name only: its rules are stricter than the ones of Go.
        .filter(|t| t.id != "gofumpt" || how.tool == "gofumpt")
        .find_map(|t| ground.program(t).map(|p| (t, p)));
    let Some((tool, (program, _))) = found else {
        return Err(
            match TOOLS.iter().filter(wanted).find(|t| t.id == how.tool) {
                Some(t) if !t.install.is_empty() => GuiError {
                    code: "no_tool".to_owned(),
                    message: format!("{} is not here. Add it with: {}", t.name, t.install),
                },
                _ => no_tool(language),
            },
        );
    };
    if text.len() > LONGEST {
        return Err(GuiError::internal("This file is too long to be laid out."));
    }
    // The name of the file is part of what some of them look at.
    let folder = if on_files(tool) {
        Some(
            tempfile::Builder::new()
                .prefix("cipi-format-")
                .tempdir()
                .map_err(io)?,
        )
    } else {
        None
    };
    let copy = folder.as_ref().map(|f| {
        f.path()
            .join(file.file_name().unwrap_or(OsStr::new("file")))
    });
    if let Some(copy) = &copy {
        std::fs::write(copy, &text).map_err(io)?;
    }
    let config = ground.config(tool, Some(file));
    let mut command = start(&program, tool.from == From::Composer)?;
    command.args(arguments(
        tool,
        how,
        config.as_deref(),
        root,
        file,
        copy.as_deref().unwrap_or(file),
    ));
    // `rustfmt` looks for its settings from here, and picks its version.
    if tool.id == "rustfmt" {
        if let Some(folder) = file.parent().filter(|f| f.is_dir()) {
            command.current_dir(folder);
        }
    }
    command
        .env("PHP_CS_FIXER_IGNORE_ENV", "1")
        // So that what they say of a mistake is not broken into lines.
        .env("COLUMNS", "500")
        .env("NO_COLOR", "1");
    let given = if on_files(tool) {
        None
    } else {
        Some(text.as_str())
    };
    let (code, out, complaints) = run(command, given).await?;
    let result = match &copy {
        Some(copy) => std::fs::read_to_string(copy).map_err(io)?,
        None => out.clone(),
    };
    let done = match tool.id {
        // It says with these how many things it put right.
        "phpcbf" => matches!(code, Some(0..=2)) && !result.is_empty(),
        "rubocop" | "standardrb" | "twig-cs-fixer" => matches!(code, Some(0 | 1)),
        _ => code == Some(0),
    };
    // Never a blank page in the place of some code.
    if done && (!result.trim().is_empty() || text.trim().is_empty()) {
        return Ok(Formatted {
            tool: tool.name,
            text: Some(result),
            mistake: None,
        });
    }
    let said = if complaints.trim().is_empty() {
        out
    } else {
        complaints
    };
    if let Some(mistake) = slip(&said) {
        return Ok(Formatted {
            tool: tool.name,
            text: None,
            mistake: Some(mistake),
        });
    }
    let plain = without_colors(&said);
    let why = plain
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("It did not say why.");
    Err(GuiError::internal(format!(
        "{} could not do it. {}",
        tool.name,
        why.trim_start_matches("[error] ")
    )))
}

/// Runs a command that reads `given`: how it ended, what it gave back and what
/// it complained of.
async fn run(
    mut command: Command,
    given: Option<&str>,
) -> Result<(Option<i32>, String, String), GuiError> {
    command
        .stdin(if given.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command.spawn().map_err(io)?;
    let pipe = child.stdin.take();
    let write = async {
        if let (Some(mut pipe), Some(text)) = (pipe, given) {
            // One that stops before the end says why by itself.
            let _ = pipe.write_all(text.as_bytes()).await;
            let _ = pipe.shutdown().await;
        }
    };
    let both = async { tokio::join!(write, child.wait_with_output()).1 };
    let out = tokio::time::timeout(LIMIT, both)
        .await
        .map_err(|_| GuiError::internal("It took too long, so it was stopped."))?
        .map_err(io)?;
    Ok((
        out.status.code(),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    ))
}

/// The tools Cipi knows, with the ones that are here: in the project of
/// `site`, or on this computer.
#[tauri::command]
pub async fn site_formatters(site: Option<String>) -> Result<Vec<Found>, GuiError> {
    let site = match site {
        Some(name) => Some(site_env::find(&name).await?),
        None => None,
    };
    let ground = Ground::of(site.as_ref());
    Ok(TOOLS
        .iter()
        .map(|t| Found {
            id: t.id,
            name: t.name,
            languages: t.languages,
            place: ground.program(t).map(|(_, place)| place),
            config: ground.config(t, None),
            install: t.install,
        })
        .collect())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic)]
mod tests {
    use super::*;

    fn ground(root: &Path) -> Ground {
        Ground {
            root: Some(root.to_path_buf()),
            path: std::env::var_os("PATH").unwrap_or_default(),
            home: std::env::var_os("HOME").map(PathBuf::from),
        }
    }
    fn here(id: &str) -> bool {
        let tool = TOOLS.iter().find(|t| t.id == id).unwrap();
        let none = Ground {
            root: None,
            path: std::env::var_os("PATH").unwrap_or_default(),
            home: std::env::var_os("HOME").map(PathBuf::from),
        };
        none.program(tool).is_some()
    }
    async fn lay_out(root: &Path, path: &str, text: &str, how: How) -> Result<Formatted, GuiError> {
        let root = root.canonicalize().unwrap();
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        let ground = ground(&root);
        format(
            &ground,
            &root,
            &file,
            path,
            text.to_owned(),
            &how,
            |program, _| {
                let mut c = Command::new(program);
                c.current_dir(&root);
                Ok(c)
            },
        )
        .await
    }

    #[tokio::test]
    async fn lays_out_go() {
        if !here("gofmt") {
            return;
        }
        let top = tempfile::tempdir().unwrap();
        let how = How {
            tool: "gofmt".to_owned(),
            ..How::default()
        };
        let messy = "package main\nimport \"fmt\"\nfunc main() {\nfmt.Println( \"hi\" )\n  x:=[]int{ 1,2 }\n_ = x\n}\n";
        let done = lay_out(top.path(), "main.go", messy, how.clone())
            .await
            .unwrap();
        assert_eq!(done.tool, "gofmt");
        assert_eq!(
            done.text.unwrap(),
            "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"hi\")\n\tx := []int{1, 2}\n\t_ = x\n}\n"
        );
        // The file is not written: what is in the editor is of the editor.
        assert!(!top.path().join("main.go").exists());

        let broken = lay_out(
            top.path(),
            "main.go",
            "package main\n\nfunc main() {\n\tx := \n}\n",
            how,
        )
        .await
        .unwrap();
        assert!(broken.text.is_none());
        let mistake = serde_json::to_value(broken.mistake.unwrap()).unwrap();
        assert_eq!(mistake["line"], 5);
        assert!(
            mistake["message"].as_str().unwrap().contains("expected"),
            "{mistake}"
        );
    }

    #[tokio::test]
    async fn lays_out_rust_with_the_edition_of_its_package() {
        if !here("rustfmt") {
            return;
        }
        let top = tempfile::tempdir().unwrap();
        std::fs::write(
            top.path().join("Cargo.toml"),
            "[package]\nname = \"a\"\nedition = \"2021\"\n",
        )
        .unwrap();
        // `async` is not a word of the first edition.
        let done = lay_out(
            top.path(),
            "src/lib.rs",
            "pub async fn a( )->u8{ 1 }\nmod other;\n",
            How::default(),
        )
        .await
        .unwrap();
        assert_eq!(
            done.text.unwrap(),
            "pub async fn a() -> u8 {\n    1\n}\nmod other;\n"
        );
        let how = How {
            size: Some(2),
            ..How::default()
        };
        let done = lay_out(
            top.path(),
            "src/lib.rs",
            "fn a(){ b(); c() }\n",
            how.clone(),
        )
        .await
        .unwrap();
        assert_eq!(done.text.unwrap(), "fn a() {\n  b();\n  c()\n}\n");
        // What the project says comes first.
        std::fs::write(top.path().join("rustfmt.toml"), "tab_spaces = 3\n").unwrap();
        let done = lay_out(top.path(), "src/lib.rs", "fn a(){ b(); c() }\n", how)
            .await
            .unwrap();
        assert_eq!(done.text.unwrap(), "fn a() {\n   b();\n   c()\n}\n");
        let broken = lay_out(
            top.path(),
            "src/lib.rs",
            "fn a() {\n    let x = ;\n}\n",
            How::default(),
        )
        .await
        .unwrap();
        let mistake = serde_json::to_value(broken.mistake.unwrap()).unwrap();
        assert_eq!(
            (&mistake["line"], &mistake["message"]),
            (&2.into(), &"expected expression, found `;`".into())
        );
    }

    #[tokio::test]
    async fn lays_out_what_else_is_here() {
        let top = tempfile::tempdir().unwrap();
        if here("ruff") {
            let done = lay_out(top.path(), "a.py", "x = { 'a':1 }\n", How::default())
                .await
                .unwrap();
            assert_eq!(done.text.unwrap(), "x = {\"a\": 1}\n");
            let broken = lay_out(top.path(), "a.py", "x = (\n", How::default())
                .await
                .unwrap();
            assert!(broken.mistake.is_some());
        }
        if here("prettier") {
            let how = How {
                single_quotes: Some(true),
                semicolons: Some(false),
                ..How::default()
            };
            let done = lay_out(top.path(), "a.js", "const a = {b:\"c\"};", how)
                .await
                .unwrap();
            assert_eq!(done.text.unwrap(), "const a = { b: 'c' }\n");
            let broken = lay_out(top.path(), "a.js", "const a =;\n", How::default())
                .await
                .unwrap();
            let mistake = serde_json::to_value(broken.mistake.unwrap()).unwrap();
            assert_eq!(mistake["line"], 1);
        }
        let none = lay_out(top.path(), "a.xyz", "x", How::default())
            .await
            .unwrap_err();
        assert_eq!(none.code, "no_tool");
        let none = lay_out(top.path(), "a.php", "<?php\n", How::default())
            .await
            .unwrap_err();
        assert!(
            none.message.contains("composer require laravel/pint"),
            "{}",
            none.message
        );
    }

    #[test]
    fn finds_where_a_tool_complains() {
        let of = |said: &str| slip(said).map(|m| serde_json::to_value(m).unwrap());
        let line = |said: &str| of(said).unwrap()["line"].as_u64().unwrap();
        let message = |said: &str| of(said).unwrap()["message"].as_str().unwrap().to_owned();
        let go = "<standard input>:12:5: expected ';', found x";
        assert_eq!(
            (line(go), message(go).as_str()),
            (12, "expected ';', found x")
        );
        let js = "[error] /a/b.js: SyntaxError: Unexpected token (3:14)\n[error]   1 | x";
        assert_eq!((line(js), message(js).as_str()), (3, "Unexpected token"));
        let rust = "\u{1b}[31merror\u{1b}[0m: expected one of `!`\n --> <stdin>:7:2\n";
        assert_eq!(
            (line(rust), message(rust).as_str()),
            (7, "expected one of `!`")
        );
        let php = "  ! app/A.php  Parse error: syntax error, unexpected token \"}\" on line 9.";
        assert_eq!(
            (line(php), message(php).as_str()),
            (9, "syntax error, unexpected token \"}\"")
        );
        let json = r#"{"errors":[{"message":"Parse error: syntax error, unexpected token \"(\" on line 4."}]}"#;
        assert_eq!(
            (line(json), message(json).as_str()),
            (4, "syntax error, unexpected token \"(\"")
        );
        assert!(of("something else at 12").is_none());
    }

    #[test]
    fn a_project_says_which_tool_it_wants() {
        let top = tempfile::tempdir().unwrap();
        let root = top.path();
        std::fs::create_dir_all(root.join("node_modules/.bin")).unwrap();
        std::fs::create_dir_all(root.join("web/src")).unwrap();
        std::fs::write(root.join("node_modules/.bin/prettier"), "").unwrap();
        std::fs::write(root.join("web/.prettierrc"), "{}").unwrap();
        std::fs::write(
            root.join("pyproject.toml"),
            "[tool.black]\nline-length = 90\n",
        )
        .unwrap();
        let ground = ground(root);
        let tool = |id: &str| TOOLS.iter().find(|t| t.id == id).unwrap();
        assert_eq!(ground.program(tool("prettier")).unwrap().1, "project");
        assert!(ground.program(tool("pint")).is_none());
        let file = root.join("web/src/a.js");
        assert_eq!(
            ground.config(tool("prettier"), Some(&file)).as_deref(),
            Some("web/.prettierrc")
        );
        assert_eq!(ground.config(tool("prettier"), None), None);
        assert!(ground.config(tool("black"), None).is_some());
        assert!(ground.config(tool("ruff"), None).is_none());
        assert_eq!(language("resources/views/a.blade.php"), Some("blade"));
        assert_eq!(language("a/Dockerfile"), None);
    }
}
