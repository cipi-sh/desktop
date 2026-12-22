use std::collections::BTreeMap;
use std::sync::{Mutex, PoisonError};

use crate::{check, SecretError, SecretStore, StoreKind};

/// A store that forgets everything with the process, for tests.
#[derive(Debug, Default)]
pub struct MemoryStore(Mutex<BTreeMap<(String, String), String>>);

impl SecretStore for MemoryStore {
    fn get(&self, service: &str, account: &str) -> Result<Option<String>, SecretError> {
        check(service, account, None)?;
        let map = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        Ok(map.get(&(service.to_owned(), account.to_owned())).cloned())
    }

    fn set(&self, service: &str, account: &str, secret: &str) -> Result<(), SecretError> {
        check(service, account, Some(secret))?;
        let mut map = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        map.insert((service.to_owned(), account.to_owned()), secret.to_owned());
        Ok(())
    }

    fn delete(&self, service: &str, account: &str) -> Result<(), SecretError> {
        check(service, account, None)?;
        let mut map = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        map.remove(&(service.to_owned(), account.to_owned()));
        Ok(())
    }

    fn kind(&self) -> StoreKind {
        StoreKind::Memory
    }
}
