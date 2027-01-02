//! What the settings of Codex have that a server given for one turn has to
//! live with: given settings are added to them, they do not take their place.

use toml::{Table, Value};

/// The parts of `config.toml` that matter here.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct CodexHas {
    /// The names of its servers.
    pub servers: Vec<String>,
    /// The variables the user hides from the commands it runs.
    pub hidden: Vec<String>,
}

impl CodexHas {
    /// Reads `text`. What cannot be read counts as not there: Codex says so.
    pub fn read(text: &str) -> Self {
        let Ok(all) = text.parse::<Table>() else {
            return Self::default();
        };
        Self {
            servers: all
                .get("mcp_servers")
                .and_then(Value::as_table)
                .map(|t| t.keys().cloned().collect())
                .unwrap_or_default(),
            hidden: all
                .get("shell_environment_policy")
                .and_then(|p| p.get("exclude")?.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_matters() {
        let text = "model = \"x\"\n[mcp_servers.docs]\nurl = \"https://d.dev\"\n[shell_environment_policy]\nexclude = [\"AWS_*\"]\n";
        let has = CodexHas::read(text);
        assert_eq!(
            (has.servers, has.hidden),
            (vec!["docs".to_owned()], vec!["AWS_*".to_owned()])
        );
        assert_eq!(CodexHas::read("= no"), CodexHas::default());
    }
}
