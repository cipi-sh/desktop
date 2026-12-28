//! The parts of `cipi-local use` that concern this terminal and this folder.
//!
//! Setting the global default or a site's version is a request to the daemon and
//! goes the usual way. Here is the rest: choosing a version for the terminal only,
//! naming the current folder's site with `.`, and saying which PHP runs here and
//! why - after every change, and on its own as `cipi-local use`.
//!
//! Unix-only.

use std::path::{Path, PathBuf};
use std::process::ExitCode;

use cipi_core::PhpVersion;
use cipi_platform::{ActivePaths, Paths, PlatformDirs};

use crate::cli::Command;
use crate::php_choice::{
    choose, current_dir, folder_site, load_config, terminal_version, ChoiceError, FolderSite,
    PhpChoice, PhpSource,
};
use crate::shim::{cli_binary, installed_versions};
use crate::terminal_php::Terminal;

/// Run `cipi-local use` without a version for everybody: show what runs here
/// (no arguments), or set (`<version> --terminal`) or clear (`--default
/// --terminal`) this terminal's version.
#[must_use]
pub fn run(version: Option<&str>, default: bool, terminal: bool, json: bool) -> ExitCode {
    let dirs = match ActivePaths::new().resolve() {
        Ok(d) => d,
        Err(e) => {
            return fail(
                &crate::t!("cli-shims-dirs-unresolved", error = e.to_string()),
                74,
            )
        }
    };
    let done = match (version, default, terminal) {
        (None, false, false) => return show(&dirs, json),
        (Some(version), false, true) => choose_for_terminal(&dirs, version),
        (None, true, true) => with_terminal(|t| t.clear(&dirs)),
        _ => Err((crate::t!("cli-php-use-which-version"), 2)),
    };
    if let Err((message, code)) = done {
        return fail(&message, code);
    }
    let here = Here::look(&dirs);
    if json {
        println!("{}", here.json());
    } else {
        println!("{}", here.sentence());
        here.print_warnings();
    }
    ExitCode::SUCCESS
}

/// Replace `.` in `cipi-local use . 8.3` / `cipi-local use . --default` with the
/// name of the site the current folder belongs to.
///
/// # Errors
///
/// Returns the exit code, the message already printed, when the folder isn't in
/// any site.
pub fn name_this_folder(command: &mut Command) -> Result<(), ExitCode> {
    let Command::Use { first, .. } = command else {
        return Ok(());
    };
    if first.as_deref() != Some(".") {
        return Ok(());
    }
    let site = ActivePaths::new().resolve().ok().and_then(|dirs| {
        let config = load_config(&dirs)?;
        folder_site(&config, &current_dir()?)
    });
    match site {
        Some(site) => {
            *first = Some(site.name);
            Ok(())
        }
        None => Err(fail(&crate::t!("cli-php-use-no-site-here"), 2)),
    }
}

/// After the global default or a site's version changed: what runs here now, which
/// may still be something else.
pub fn print_here() {
    let Ok(dirs) = ActivePaths::new().resolve() else {
        return;
    };
    let here = Here::look(&dirs);
    println!("{}", here.sentence());
    here.print_warnings();
}

fn fail(message: &str, code: u8) -> ExitCode {
    eprintln!("cipi: {message}");
    ExitCode::from(code)
}

type Failure = (String, u8);

fn choose_for_terminal(dirs: &PlatformDirs, version: &str) -> Result<(), Failure> {
    let parsed = crate::map::parse_php(version).map_err(|e| (e.user_message(), 2))?;
    if !cli_binary(dirs, &parsed.to_string()).is_file() {
        return Err((
            crate::t!("cli-shims-php-not-installed", version = parsed.to_string()),
            2,
        ));
    }
    with_terminal(|t| t.choose(dirs, parsed))
}

fn with_terminal(act: impl FnOnce(Terminal) -> std::io::Result<()>) -> Result<(), Failure> {
    let terminal =
        Terminal::current().ok_or_else(|| (crate::t!("cli-php-terminal-unknown-session"), 2))?;
    act(terminal).map_err(|e| {
        (
            crate::t!("cli-php-terminal-failed", error = e.to_string()),
            74,
        )
    })
}

fn show(dirs: &PlatformDirs, json: bool) -> ExitCode {
    let here = Here::look(dirs);
    if json {
        println!("{}", here.json());
    } else {
        println!("{}\n", here.sentence());
        for line in here.table() {
            println!("{line}");
        }
        here.print_warnings();
    }
    if here.choice.is_ok() {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(2)
    }
}

/// Which program a bare `php` starts in this terminal.
#[derive(Debug, Clone, PartialEq, Eq)]
enum PhpOnPath {
    Cipi,
    Other(PathBuf),
    Missing,
}

/// Everything `cipi-local use` reports, read once.
struct Here {
    choice: Result<PhpChoice, ChoiceError>,
    /// The message of `choice`'s error, if any.
    problem: Option<String>,
    terminal: Option<PhpVersion>,
    site: Option<FolderSite>,
    default: Option<PhpVersion>,
    installed: Vec<PhpVersion>,
    on_path: PhpOnPath,
}

impl Here {
    fn look(dirs: &PlatformDirs) -> Self {
        let cwd = current_dir();
        let terminal = terminal_version(dirs);
        let config = load_config(dirs);
        let choice = choose(dirs, cwd.as_deref(), terminal);
        Self {
            problem: choice.as_ref().err().map(|e| e.message(dirs)),
            choice,
            terminal,
            site: config
                .as_ref()
                .zip(cwd)
                .and_then(|(config, cwd)| folder_site(config, &cwd)),
            default: config.map(|c| c.php.default),
            installed: installed_versions(dirs),
            on_path: php_on_path(std::env::var_os("PATH").as_deref(), &dirs.data.join("bin")),
        }
    }

    /// Which PHP runs here and why, in one sentence.
    fn sentence(&self) -> String {
        let choice = match &self.choice {
            Ok(choice) => choice,
            Err(_) => {
                return self
                    .problem
                    .clone()
                    .unwrap_or_else(|| crate::t!("cli-shims-no-php-installed"))
            }
        };
        let version = choice.minor.clone();
        match &choice.source {
            PhpSource::Terminal => crate::t!("cli-php-here-terminal", version = version),
            PhpSource::Default => crate::t!("cli-php-here-default", version = version),
            PhpSource::Site(site) => {
                let pinned = self.site.as_ref().is_some_and(|s| s.pinned.is_some());
                if pinned {
                    crate::t!("cli-php-here-site", version = version, site = site.as_str())
                } else {
                    crate::t!(
                        "cli-php-here-site-default",
                        version = version,
                        site = site.as_str()
                    )
                }
            }
        }
    }

    /// The three choices in the order they win, each with the command that sets
    /// it, then the versions there are to choose from.
    fn table(&self) -> Vec<String> {
        let example = self
            .installed
            .iter()
            .find(|v| {
                self.choice
                    .as_ref()
                    .map_or(true, |c| c.minor != v.to_string())
            })
            .or_else(|| self.installed.first())
            .map_or_else(|| "8.4".to_owned(), ToString::to_string);
        let mut rows = vec![(
            crate::t!("cli-php-row-terminal"),
            self.terminal
                .map_or_else(|| crate::t!("cli-php-row-not-set"), |v| v.to_string()),
            match self.terminal {
                Some(_) => "cipi-local use --default --terminal".to_owned(),
                None => format!("cipi-local use {example} --terminal"),
            },
        )];
        rows.push((
            crate::t!("cli-php-row-folder"),
            match &self.site {
                None => crate::t!("cli-php-row-no-site"),
                Some(FolderSite { name, pinned: None }) => {
                    crate::t!("cli-php-row-site-default", site = name.as_str())
                }
                Some(FolderSite {
                    name,
                    pinned: Some(version),
                }) => crate::t!(
                    "cli-php-row-site",
                    site = name.as_str(),
                    version = version.to_string()
                ),
            },
            match &self.site {
                None => String::new(),
                Some(_) => format!("cipi-local use . {example}"),
            },
        ));
        rows.push((
            crate::t!("cli-php-row-default"),
            self.default
                .map_or_else(|| crate::t!("cli-php-row-not-set"), |v| v.to_string()),
            format!("cipi-local use {example}"),
        ));
        let installed = self
            .installed
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join(", ");
        rows.push((
            crate::t!("cli-php-row-installed"),
            if installed.is_empty() {
                crate::t!("cli-php-row-none")
            } else {
                installed
            },
            String::new(),
        ));
        let width = |column: fn(&(String, String, String)) -> &String| {
            rows.iter()
                .map(|r| column(r).chars().count())
                .max()
                .unwrap_or(0)
        };
        let (first, second) = (width(|r| &r.0), width(|r| &r.1));
        rows.iter()
            .map(|(what, value, command)| {
                format!("  {what:<first$}   {value:<second$}   {command}")
                    .trim_end()
                    .to_owned()
            })
            .collect()
    }

    /// Say so when another program's `php` answers in this terminal, since then
    /// none of the choices above has any effect on it.
    fn print_warnings(&self) {
        match &self.on_path {
            PhpOnPath::Cipi => {}
            PhpOnPath::Other(path) => eprintln!(
                "\ncipi: {}",
                crate::t!("cli-php-path-other", path = path.display().to_string())
            ),
            PhpOnPath::Missing => eprintln!("\ncipi: {}", crate::t!("cli-php-path-missing")),
        }
    }

    fn json(&self) -> serde_json::Value {
        let mut value = match &self.choice {
            Ok(choice) => crate::exec_cmd::which_json(choice),
            Err(_) => serde_json::json!({
                "path": null, "version": null, "site": null, "source": null,
                "error": self.problem,
            }),
        };
        let more = serde_json::json!({
            "terminal": self.terminal.map(|v| v.to_string()),
            "default": self.default.map(|v| v.to_string()),
            "installed": self.installed.iter().map(ToString::to_string).collect::<Vec<_>>(),
            "php_on_path": match &self.on_path {
                PhpOnPath::Cipi => "cipi",
                PhpOnPath::Other(_) => "other",
                PhpOnPath::Missing => "missing",
            },
            "php_on_path_file": match &self.on_path {
                PhpOnPath::Other(path) => Some(path.display().to_string()),
                _ => None,
            },
        });
        if let (Some(value), serde_json::Value::Object(more)) = (value.as_object_mut(), more) {
            value.extend(more);
        }
        value
    }
}

/// The first `php` on `path`, told apart from Cipi's own in `data_bin`. A link
/// that ends at Cipi's shim counts as Cipi.
fn php_on_path(path: Option<&std::ffi::OsStr>, data_bin: &Path) -> PhpOnPath {
    let Some(found) = path
        .map(std::env::split_paths)
        .into_iter()
        .flatten()
        .map(|dir| dir.join("php"))
        .find(|candidate| candidate.is_file())
    else {
        return PhpOnPath::Missing;
    };
    let real = |p: &Path| std::fs::canonicalize(p).ok();
    let ours = data_bin.join("php");
    if found == ours || real(&found).is_some_and(|f| Some(f) == real(&ours)) {
        PhpOnPath::Cipi
    } else {
        PhpOnPath::Other(found)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic, clippy::indexing_slicing)]
mod tests {
    use super::*;

    fn here(source: PhpSource, site: Option<FolderSite>) -> Here {
        Here {
            choice: Ok(PhpChoice {
                php_bin: PathBuf::from("/d/php/php-8.3/bin/php"),
                minor: "8.3".to_owned(),
                source,
            }),
            problem: None,
            terminal: None,
            site,
            default: Some(PhpVersion::new(8, 5)),
            installed: vec![PhpVersion::new(8, 5), PhpVersion::new(8, 3)],
            on_path: PhpOnPath::Cipi,
        }
    }

    fn blog(pinned: Option<PhpVersion>) -> FolderSite {
        FolderSite {
            name: "blog".to_owned(),
            pinned,
        }
    }

    #[test]
    fn the_sentence_says_which_choice_won() {
        let pinned = here(
            PhpSource::Site("blog".to_owned()),
            Some(blog(Some(PhpVersion::new(8, 3)))),
        );
        assert!(pinned.sentence().contains("8.3"), "{}", pinned.sentence());
        assert!(pinned.sentence().contains("blog"), "{}", pinned.sentence());
        let unpinned = here(PhpSource::Site("blog".to_owned()), Some(blog(None)));
        assert_ne!(pinned.sentence(), unpinned.sentence());
        assert!(unpinned.sentence().contains("global default"));
        let terminal = here(PhpSource::Terminal, None);
        assert!(terminal.sentence().contains("this terminal"));
    }

    #[test]
    fn the_table_offers_a_version_other_than_the_current_one() {
        let table = here(PhpSource::Default, None).table().join("\n");
        assert!(table.contains("cipi-local use 8.5 --terminal"), "{table}");
        assert!(!table.contains("cipi-local use ."), "{table}");
        let table = here(
            PhpSource::Site("blog".to_owned()),
            Some(blog(Some(PhpVersion::new(8, 3)))),
        )
        .table()
        .join("\n");
        assert!(table.contains("cipi-local use . 8.5"), "{table}");
        assert!(table.contains("8.5, 8.3"), "{table}");
    }

    #[test]
    fn json_keeps_the_fields_of_which_and_adds_the_rest() {
        let mut here = here(PhpSource::Terminal, None);
        here.terminal = Some(PhpVersion::new(8, 3));
        here.on_path = PhpOnPath::Other(PathBuf::from("/opt/homebrew/bin/php"));
        let value = here.json();
        assert_eq!(value["version"], "8.3");
        assert_eq!(value["source"], "terminal");
        assert_eq!(value["terminal"], "8.3");
        assert_eq!(value["default"], "8.5");
        assert_eq!(value["installed"], serde_json::json!(["8.5", "8.3"]));
        assert_eq!(value["php_on_path"], "other");
        assert_eq!(value["php_on_path_file"], "/opt/homebrew/bin/php");
    }

    #[test]
    fn json_reports_a_missing_version_as_an_error() {
        let mut here = here(PhpSource::Terminal, None);
        here.choice = Err(ChoiceError::TerminalPhpMissing(PhpVersion::new(8, 3)));
        here.problem = Some("not installed".to_owned());
        let value = here.json();
        assert_eq!(value["version"], serde_json::Value::Null);
        assert_eq!(value["error"], "not installed");
    }

    #[test]
    fn php_on_path_tells_cipi_from_another_program() {
        let tmp = tempfile::tempdir().unwrap();
        let ours = tmp.path().join("data/bin");
        let theirs = tmp.path().join("other/bin");
        let linked = tmp.path().join("linked/bin");
        for dir in [&ours, &theirs, &linked] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(ours.join("php"), "").unwrap();
        std::fs::write(theirs.join("php"), "").unwrap();
        std::os::unix::fs::symlink(ours.join("php"), linked.join("php")).unwrap();
        let on = |dirs: &[&PathBuf]| php_on_path(Some(&std::env::join_paths(dirs).unwrap()), &ours);
        assert_eq!(on(&[&ours, &theirs]), PhpOnPath::Cipi);
        assert_eq!(on(&[&linked, &theirs]), PhpOnPath::Cipi);
        assert_eq!(on(&[&theirs, &ours]), PhpOnPath::Other(theirs.join("php")));
        assert_eq!(on(&[&tmp.path().to_path_buf()]), PhpOnPath::Missing);
        assert_eq!(php_on_path(None, &ours), PhpOnPath::Missing);
    }
}
