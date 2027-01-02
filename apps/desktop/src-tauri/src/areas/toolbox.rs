//! The Toolbox for the UI: `cipi_checks` brings back the facts, and the
//! interface says what they mean. Nothing here is kept: what is typed in the
//! Toolbox is gone with the window.

use std::path::PathBuf;
use std::sync::Arc;

use cipi_checks::{
    Algorithm, Ask, Audit, Certificate, CheckError, Exchange, Holder, Knock, Local, Project,
    Record, Resolver,
};
use cipi_core::network::ResolvedProxy;
use cipi_remote::Network;
use serde::Serialize;
use serde_json::Value;

use super::blocking;
use crate::error::GuiError;

impl From<CheckError> for GuiError {
    fn from(error: CheckError) -> Self {
        Self {
            code: error.code().to_owned(),
            message: error.to_string(),
        }
    }
}

/// The proxy of the settings, and the sites of this computer. Both are read
/// each time: a check is rare, and the settings may have just changed.
pub(super) async fn surroundings() -> Result<(ResolvedProxy, Local), GuiError> {
    blocking(|| {
        let dirs = crate::autostart::resolve_dirs()
            .ok_or_else(|| GuiError::internal("This user has no home folder."))?;
        let settings = dirs.config.join("cipi.toml");
        let tld = cipi_config::Config::load(&settings)
            .unwrap_or_default()
            .tld
            .as_str()
            .to_owned();
        let network = Network::new(
            settings,
            dirs.data.join(cipi_core::network::ENV_FILE_NAME),
            Arc::new(cipi_platform::ActiveSystemProxySource::new()),
            |name| std::env::var(name).ok(),
        );
        let local = Local {
            tld,
            authority: std::fs::read_to_string(dirs.data.join("ca.cert.pem")).ok(),
        };
        Ok((network.resolved(), local))
    })
    .await
}

/// Makes a request and brings back the whole answer.
#[tauri::command]
pub async fn toolbox_request(ask: Ask) -> Result<Exchange, GuiError> {
    let (proxy, local) = surroundings().await?;
    Ok(cipi_checks::ask(&ask, &proxy, Some(&local)).await?)
}

/// The certificate a host shows, also one to refuse.
#[tauri::command]
pub async fn toolbox_certificate(host: String, port: u16) -> Result<Certificate, GuiError> {
    let (proxy, local) = surroundings().await?;
    Ok(cipi_checks::certificate_at(&host, port, &proxy, Some(&local)).await?)
}

/// The records of one kind, or why there is no answer.
#[derive(Debug, Serialize)]
pub struct Answer {
    kind: String,
    records: Vec<Record>,
    problem: Option<String>,
}

/// The records of a name, one answer for each kind.
#[tauri::command]
pub async fn toolbox_dns(
    name: String,
    kinds: Vec<String>,
    resolver: Resolver,
) -> Result<Vec<Answer>, GuiError> {
    let (proxy, _) = surroundings().await?;
    let mut asked = tokio::task::JoinSet::new();
    for (place, kind) in kinds.into_iter().take(cipi_checks::KINDS.len()).enumerate() {
        let (name, proxy) = (name.clone(), proxy.clone());
        asked.spawn(async move {
            let found = cipi_checks::records(resolver, &name, &kind, &proxy).await;
            (place, kind, found)
        });
    }
    let mut answers = Vec::new();
    while let Some(done) = asked.join_next().await {
        let (place, kind, found) = done.map_err(|e| GuiError::internal(e.to_string()))?;
        let (records, problem) = match found {
            Ok(records) => (records, None),
            // A name that is not one is the same mistake for every kind.
            Err(error @ CheckError::Invalid(_)) => return Err(error.into()),
            Err(error) => (Vec::new(), Some(error.to_string())),
        };
        answers.push((
            place,
            Answer {
                kind,
                records,
                problem,
            },
        ));
    }
    answers.sort_by_key(|(place, _)| *place);
    Ok(answers.into_iter().map(|(_, answer)| answer).collect())
}

/// What the registry says of a domain, or nothing.
#[tauri::command]
pub async fn toolbox_registration(domain: String) -> Result<Option<Value>, GuiError> {
    let (proxy, _) = surroundings().await?;
    Ok(cipi_checks::registration(&domain, &proxy).await?)
}

/// Until when the releases of a product are supported.
#[tauri::command]
pub async fn toolbox_lifecycle(product: String) -> Result<Option<Value>, GuiError> {
    let (proxy, _) = surroundings().await?;
    Ok(cipi_checks::lifecycle(&product, &proxy).await?)
}

/// Whether something listens on a port of a computer.
#[tauri::command]
pub async fn toolbox_knock(host: String, port: u16) -> Result<Knock, GuiError> {
    Ok(cipi_checks::knock(&host, port).await?)
}

/// The programs that listen on this computer.
#[tauri::command]
pub async fn toolbox_listening() -> Result<Vec<Holder>, GuiError> {
    blocking(|| Ok(cipi_checks::listening()?)).await
}

/// The hash of a password, as PHP makes it.
#[tauri::command]
pub async fn toolbox_password_hash(
    password: String,
    algorithm: Algorithm,
    rounds: u32,
) -> Result<String, GuiError> {
    blocking(move || Ok(cipi_checks::hash(&password, algorithm, rounds)?)).await
}

/// Whether a hash is of this password.
#[tauri::command]
pub async fn toolbox_password_verify(password: String, hash: String) -> Result<bool, GuiError> {
    blocking(move || Ok(cipi_checks::verify(&password, &hash)?)).await
}

/// What the files of a project say.
#[tauri::command]
pub async fn toolbox_project(path: PathBuf) -> Result<Project, GuiError> {
    blocking(move || Ok(cipi_checks::look_at(&folder(path)?))).await
}

/// The known vulnerabilities of the packages of a project.
#[tauri::command]
pub async fn toolbox_audit(path: PathBuf) -> Result<Audit, GuiError> {
    let (proxy, _) = surroundings().await?;
    let (packages, private) = blocking(move || Ok(cipi_checks::installed(&folder(path)?))).await?;
    Ok(cipi_checks::audit(packages, private, &proxy).await?)
}

fn folder(path: PathBuf) -> Result<PathBuf, GuiError> {
    if path.is_absolute() && path.is_dir() {
        Ok(path)
    } else {
        Err(GuiError::daemon("not_found", "This folder is not there."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_has_to_be_there() {
        assert!(folder(PathBuf::from("relative")).is_err());
        assert!(folder(PathBuf::from("/no/such/folder")).is_err());
        assert!(folder(std::env::temp_dir()).is_ok());
    }

    #[test]
    fn a_failed_check_keeps_its_kind() {
        let error = GuiError::from(CheckError::Certificate("no".to_owned()));
        assert_eq!(
            (error.code.as_str(), error.message.as_str()),
            ("certificate", "no")
        );
    }
}
