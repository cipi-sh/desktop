//! What the editor asks the PHP of a site about one of its files: whether it
//! is valid.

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

impl Mistake {
    pub fn new(line: usize, message: &str) -> Self {
        Self {
            line,
            message: message.to_owned(),
        }
    }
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
