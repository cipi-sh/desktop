use async_trait::async_trait;
use cipi_dbclient::{DbError, Dialer, Direct, Endpoint};
use cipi_vault::Id;
use tauri::AppHandle;

/// The way to a database's server: straight, or through an SSH item.
///
/// This is the one place to change to plug in `cipi-ssh`. [`Endpoint`] wants
/// the local address of a tunnel and something to keep, whose drop closes it:
/// the tunnel itself. It is asked again when a tunnel has died.
pub(super) fn dialer(_app: &AppHandle, ssh_id: Option<&Id>) -> Box<dyn Dialer> {
    match ssh_id {
        None => Box::new(Direct),
        Some(_) => Box::new(NoTunnel),
    }
}

struct NoTunnel;

#[async_trait]
impl Dialer for NoTunnel {
    async fn endpoint(&self, _host: &str, _port: u16) -> Result<Endpoint, DbError> {
        Err(DbError::Unsupported(
            "This version of Cipi cannot go through SSH to a database yet.".to_owned(),
        ))
    }
}
