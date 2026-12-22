//! Putting a public key on a server, as `ssh-copy-id` does.

use serde::Serialize;

use crate::connection::Connection;
use crate::error::SshError;
use crate::keys::parse_public;

/// What came of installing a key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Installed {
    /// It was added.
    Added,
    /// It was there already.
    Present,
}

/// One line on purpose, without quotes of its own: it goes between single
/// quotes to whatever shell the user has. The key comes on stdin. A last line
/// without a line break is ended first, or the two keys would run together.
const SCRIPT: &str = "umask 077; \
IFS= read -r key || exit 1; \
blob=$(printf \"%s\\n\" \"$key\" | cut -d\" \" -f2); \
cd || exit 1; \
mkdir -p .ssh || exit 1; \
file=.ssh/authorized_keys; \
if [ -f \"$file\" ] && grep -v \"^[[:space:]]*#\" \"$file\" | grep -qF -- \"$blob\"; then echo present; else \
if [ -s \"$file\" ] && [ -n \"$(tail -c 1 \"$file\")\" ]; then echo >> \"$file\" || exit 1; fi; \
printf \"%s\\n\" \"$key\" >> \"$file\" || exit 1; echo added; fi; \
chmod 700 .ssh; chmod 600 \"$file\"; \
if command -v restorecon >/dev/null 2>&1; then restorecon -F .ssh \"$file\" >/dev/null 2>&1; fi; exit 0";

/// Lets a public key sign in to the account of the connection. Running it
/// again changes nothing, and other keys are left alone.
pub async fn install_public_key(
    connection: &Connection,
    public_key: &str,
) -> Result<Installed, SshError> {
    let line = parse_public(public_key)?
        .to_openssh()
        .map_err(|e| SshError::KeyUnreadable(format!("That public key can't be used: {e}.")))?;
    let said = connection
        .exec(
            &format!("exec sh -c '{SCRIPT}'"),
            format!("{line}\n").as_bytes(),
        )
        .await?;
    match said.text().lines().last() {
        Some("added") => Ok(Installed::Added),
        Some("present") => Ok(Installed::Present),
        _ => {
            let why = String::from_utf8_lossy(&said.stderr);
            let why = why.trim();
            Err(SshError::Remote(if why.is_empty() {
                "it did not run the commands that add a key.".to_owned()
            } else {
                why.to_owned()
            }))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_script_fits_between_single_quotes_on_one_line() {
        assert!(!SCRIPT.contains('\''));
        assert!(!SCRIPT.contains('\n'));
        assert!(!SCRIPT.contains('!'), "csh would expand it");
    }
}
