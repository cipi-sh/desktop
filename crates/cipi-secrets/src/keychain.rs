use std::io::Write;
use std::process::{Command, Stdio};

use crate::{check, SecretError, SecretStore, StoreKind};

const SECURITY: &str = "/usr/bin/security";

/// The macOS login Keychain, through `/usr/bin/security`: the tool `cipi-cli`
/// uses too, so neither app triggers a permission prompt for the other's items.
/// A secret only ever travels on standard input, never on a command line.
#[derive(Debug, Clone, Copy)]
pub struct KeychainStore;

fn missing(stderr: &[u8]) -> bool {
    String::from_utf8_lossy(stderr).contains("could not be found")
}

fn refused(output: &[u8]) -> SecretError {
    SecretError::Store(String::from_utf8_lossy(output).trim().to_owned())
}

impl SecretStore for KeychainStore {
    fn get(&self, service: &str, account: &str) -> Result<Option<String>, SecretError> {
        check(service, account, None)?;
        let out = Command::new(SECURITY)
            .args(["find-generic-password", "-s", service, "-a", account, "-w"])
            .output()?;
        if out.status.success() {
            let secret = String::from_utf8_lossy(&out.stdout);
            return Ok(Some(secret.trim_end_matches('\n').to_owned()));
        }
        if missing(&out.stderr) {
            return Ok(None);
        }
        Err(refused(&out.stderr))
    }

    fn set(&self, service: &str, account: &str, secret: &str) -> Result<(), SecretError> {
        check(service, account, Some(secret))?;
        let mut child = Command::new(SECURITY)
            .arg("-i")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let line = format!(
            "add-generic-password -U -s {service} -a {account} -X {}\n",
            hex::encode(secret)
        );
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(line.as_bytes())?;
        }
        let out = child.wait_with_output()?;
        let said = [out.stdout, out.stderr].concat();
        let failed = String::from_utf8_lossy(&said)
            .to_lowercase()
            .contains("error");
        if out.status.success() && !failed {
            return Ok(());
        }
        Err(refused(&said))
    }

    fn delete(&self, service: &str, account: &str) -> Result<(), SecretError> {
        check(service, account, None)?;
        let out = Command::new(SECURITY)
            .args(["delete-generic-password", "-s", service, "-a", account])
            .output()?;
        if out.status.success() || missing(&out.stderr) {
            return Ok(());
        }
        Err(refused(&out.stderr))
    }

    fn kind(&self) -> StoreKind {
        StoreKind::Keychain
    }
}
