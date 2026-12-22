use std::collections::HashMap;

use secret_service::blocking::SecretService;
use secret_service::EncryptionType;

use crate::{check, SecretError, SecretStore, StoreKind};

/// GNOME Keyring, `KWallet` or another Secret Service on the session bus.
///
/// Items carry the attributes `service` and `username`, as `cipi-cli` writes
/// them. A connection is opened for each call: the bus drops idle ones and the
/// calls are rare.
#[derive(Debug, Clone, Copy)]
pub struct SecretServiceStore;

impl From<secret_service::Error> for SecretError {
    fn from(error: secret_service::Error) -> Self {
        Self::Store(error.to_string())
    }
}

fn attributes<'a>(service: &'a str, account: &'a str) -> HashMap<&'a str, &'a str> {
    HashMap::from([("service", service), ("username", account)])
}

impl SecretServiceStore {
    /// The store, if a Secret Service with a default collection answers.
    pub fn connect() -> Result<Self, SecretError> {
        let service = SecretService::connect(EncryptionType::Dh)?;
        service.get_default_collection()?;
        Ok(Self)
    }
}

impl SecretStore for SecretServiceStore {
    fn get(&self, service: &str, account: &str) -> Result<Option<String>, SecretError> {
        check(service, account, None)?;
        let bus = SecretService::connect(EncryptionType::Dh)?;
        let found = bus.search_items(attributes(service, account))?;
        let Some(item) = found.unlocked.first().or(found.locked.first()) else {
            return Ok(None);
        };
        item.ensure_unlocked()?;
        let secret = item.get_secret()?;
        String::from_utf8(secret)
            .map(Some)
            .map_err(|_| SecretError::Store("the secret is not text".to_owned()))
    }

    fn set(&self, service: &str, account: &str, secret: &str) -> Result<(), SecretError> {
        check(service, account, Some(secret))?;
        let bus = SecretService::connect(EncryptionType::Dh)?;
        let collection = bus.get_default_collection()?;
        collection.ensure_unlocked()?;
        collection.create_item(
            &format!("Cipi: {account}"),
            attributes(service, account),
            secret.as_bytes(),
            true,
            "text/plain",
        )?;
        Ok(())
    }

    fn delete(&self, service: &str, account: &str) -> Result<(), SecretError> {
        check(service, account, None)?;
        let bus = SecretService::connect(EncryptionType::Dh)?;
        let found = bus.search_items(attributes(service, account))?;
        for item in found.unlocked.iter().chain(&found.locked) {
            item.ensure_unlocked()?;
            item.delete()?;
        }
        Ok(())
    }

    fn kind(&self) -> StoreKind {
        StoreKind::SecretService
    }
}
