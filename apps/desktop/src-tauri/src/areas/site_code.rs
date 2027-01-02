//! What the editor asks the tools of a site about one of its files: whether
//! its PHP is valid, and to lay it out the way the project does.

use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tokio::process::Command;

use super::site_env;
use crate::error::GuiError;

const LIMIT: Duration = Duration::from_secs(60);

/// Where a file does not parse.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Mistake {
    line: usize,
    message: String,
}

async fn said(mut command: Command) -> Result<(bool, String), GuiError> {
    command.stdin(Stdio::null());
    let out = tokio::time::timeout(LIMIT, command.output())
        .await
        .map_err(|_| GuiError::internal("It took too long, so it was stopped."))?
        .map_err(|e| GuiError::internal(e.to_string()))?;
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    text.push_str(&String::from_utf8_lossy(&out.stderr));
    Ok((out.status.success(), text))
}

/// Checks a PHP file with the PHP of the site. None when it is fine.
#[tauri::command]
pub async fn site_php_check(site: String, path: String) -> Result<Option<Mistake>, GuiError> {
    let site = site_env::find(&site).await?;
    let file = site.inside(&path)?;
    let mut command = site.php_command(["-d", "display_errors=1", "-d", "log_errors=0", "-l"])?;
    command.arg(file);
    let (ok, text) = said(command).await?;
    Ok(if ok { None } else { mistake(&text) })
}

/// Reads `Parse error: syntax error, unexpected … in /a/b.php on line 12`.
fn mistake(text: &str) -> Option<Mistake> {
    text.lines().find_map(|line| {
        let (_, rest) = line.split_once("error: ")?;
        let (rest, number) = rest.rsplit_once(" on line ")?;
        let message = rest.rsplit_once(" in ").map_or(rest, |(m, _)| m).trim();
        Some(Mistake {
            line: number.trim().parse().ok()?,
            message: message
                .strip_prefix("syntax error, ")
                .unwrap_or(message)
                .to_owned(),
        })
    })
}

/// Lays a file out with what the project has for it: Pint for PHP, Prettier
/// for the rest. Returns which one did it.
#[tauri::command]
pub async fn site_file_format(site: String, path: String) -> Result<&'static str, GuiError> {
    let site = site_env::find(&site).await?;
    let file = site.inside(&path)?;
    let php = path.ends_with(".php") && !path.ends_with(".blade.php");
    let (tool, mut command) = if php {
        let pint = site.root().join("vendor/bin/pint");
        if !pint.is_file() {
            return Err(missing(
                "Laravel Pint",
                "composer require laravel/pint --dev",
            ));
        }
        ("Pint", site.php_command([pint.as_os_str()])?)
    } else {
        let prettier = site.root().join("node_modules/.bin/prettier");
        if !prettier.exists() {
            return Err(missing("Prettier", "npm install --save-dev prettier"));
        }
        let mut command = site.command(prettier);
        command.arg("--write");
        ("Prettier", command)
    };
    command.arg(file);
    let (ok, text) = said(command).await?;
    if ok {
        return Ok(tool);
    }
    let why = text.lines().rfind(|l| !l.trim().is_empty()).unwrap_or("");
    Err(GuiError::internal(format!("{tool} could not do it. {why}")))
}

fn missing(tool: &str, how: &str) -> GuiError {
    GuiError {
        code: "no_tool".to_owned(),
        message: format!("This project does not have {tool}. Add it with: {how}"),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn finds_the_line_of_a_mistake() {
        let said = "PHP Parse error:  syntax error, unexpected token \"}\", expecting \";\" in /a in b/x.php on line 12\nErrors parsing /a in b/x.php\n";
        let found = mistake(said).unwrap();
        assert_eq!(found.line, 12);
        assert!(found.message.starts_with("unexpected token \"}\""));
        assert!(mistake("No syntax errors detected").is_none());
    }
}
