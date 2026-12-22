use async_trait::async_trait;
use cipi_dbclient::{DbError, Dialer, Direct, Endpoint, Stage, Way};
use cipi_ssh::{open_tunnel, Options, SshError, Tunnel};
use cipi_vault::Id;
use tauri::AppHandle;

use crate::areas::ssh::{book, open_connection};
use crate::error::GuiError;

/// The way to a database's server: straight, or through an SSH item.
pub(super) fn dialer(app: &AppHandle, ssh_id: Option<&Id>) -> Box<dyn Dialer> {
    match ssh_id {
        None => Box::new(Direct),
        Some(id) => Box::new(Through {
            app: app.clone(),
            id: id.clone(),
        }),
    }
}

/// Goes through a server: over the connection the user has open to it, which
/// also covers servers that ask for a code, or over one of its own.
struct Through {
    app: AppHandle,
    id: Id,
}

/// Keeps a tunnel open for as long as the database is used.
struct Kept(Tunnel);

impl Way for Kept {
    fn problem(&self) -> Option<String> {
        self.0.last_problem()
    }
}

#[async_trait]
impl Dialer for Through {
    async fn endpoint(&self, host: &str, port: u16) -> Result<Endpoint, DbError> {
        let (target, keys) = book::target_of(&self.app, self.id.clone())
            .await
            .map_err(unknown)?;
        let tunnel = match open_connection(&self.app, &self.id, &target) {
            Some(connection) => connection.tunnel(host, port).await,
            None => open_tunnel(&target, keys, &Options::default(), host, port).await,
        }
        .map_err(|e| refused(&e))?;
        Ok(Endpoint {
            addresses: vec![tunnel.local_addr()],
            guard: Box::new(Kept(tunnel)),
        })
    }
}

fn unknown(error: GuiError) -> DbError {
    DbError::Connect {
        stage: Stage::Find,
        message: error.message,
        code: error.code,
    }
}

fn refused(error: &SshError) -> DbError {
    DbError::Connect {
        stage: Stage::Find,
        message: error.to_string(),
        code: error.code().to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_user_has_to_settle_keeps_its_code() {
        let key = cipi_ssh::HostKey {
            host: "web.example.com".to_owned(),
            port: 22,
            algorithm: "ssh-ed25519".to_owned(),
            fingerprint: "SHA256:abc".to_owned(),
        };
        for (error, code) in [
            (SshError::NoAgent, None),
            (
                SshError::HostKeyUnknown(Box::new(key)),
                Some("host_key_unknown"),
            ),
        ] {
            let told = refused(&error);
            assert_eq!(told.ssh_code(), code, "{error}");
            assert!(told.is_lost());
        }
    }
}
