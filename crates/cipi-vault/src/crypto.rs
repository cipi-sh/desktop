use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::error::VaultError;

const NONCE_LEN: usize = 24;
const SALT_LEN: usize = 16;
const KEY_LEN: usize = 32;

/// A random key; its memory is wiped when dropped.
#[derive(Clone)]
pub(crate) struct Key(Zeroizing<[u8; KEY_LEN]>);

impl Key {
    pub(crate) fn random() -> Self {
        let mut bytes = Zeroizing::new([0_u8; KEY_LEN]);
        rand::rngs::OsRng.fill_bytes(bytes.as_mut_slice());
        Self(bytes)
    }

    fn from_slice(bytes: &[u8]) -> Result<Self, VaultError> {
        let bytes: [u8; KEY_LEN] = bytes.try_into().map_err(|_| VaultError::Damaged)?;
        Ok(Self(Zeroizing::new(bytes)))
    }

    /// The key as the one line a secret store keeps.
    pub(crate) fn to_text(&self) -> Zeroizing<String> {
        Zeroizing::new(BASE64.encode(self.0.as_slice()))
    }

    pub(crate) fn from_text(text: &str) -> Result<Self, VaultError> {
        let bytes = Zeroizing::new(
            BASE64
                .decode(text.trim())
                .map_err(|_| VaultError::Damaged)?,
        );
        Self::from_slice(&bytes)
    }
}

/// Bytes sealed with a key, both parts in Base64.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Sealed {
    nonce: String,
    data: String,
}

/// Encrypts `plain`. `context` is authenticated but not stored: opening needs
/// the same one, so a sealed part cannot be moved to another place.
pub(crate) fn seal(key: &Key, plain: &[u8], context: &[u8]) -> Result<Sealed, VaultError> {
    let mut nonce = [0_u8; NONCE_LEN];
    rand::rngs::OsRng.fill_bytes(&mut nonce);
    let cipher = XChaCha20Poly1305::new(key.0.as_slice().into());
    let payload = Payload {
        msg: plain,
        aad: context,
    };
    let data = cipher
        .encrypt(XNonce::from_slice(&nonce), payload)
        .map_err(|_| VaultError::Damaged)?;
    Ok(Sealed {
        nonce: BASE64.encode(nonce),
        data: BASE64.encode(data),
    })
}

/// Decrypts what [`seal`] made with the same key and context.
pub(crate) fn open(
    key: &Key,
    sealed: &Sealed,
    context: &[u8],
) -> Result<Zeroizing<Vec<u8>>, VaultError> {
    let nonce = BASE64
        .decode(&sealed.nonce)
        .map_err(|_| VaultError::Damaged)?;
    let data = BASE64
        .decode(&sealed.data)
        .map_err(|_| VaultError::Damaged)?;
    if nonce.len() != NONCE_LEN {
        return Err(VaultError::Damaged);
    }
    let cipher = XChaCha20Poly1305::new(key.0.as_slice().into());
    let payload = Payload {
        msg: &data,
        aad: context,
    };
    cipher
        .decrypt(XNonce::from_slice(&nonce), payload)
        .map(Zeroizing::new)
        .map_err(|_| VaultError::Damaged)
}

/// The cost of turning a password into a key (Argon2id).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct KdfParams {
    /// Memory, in KiB.
    pub memory_kib: u32,
    /// Passes.
    pub passes: u32,
    /// Lanes.
    pub lanes: u32,
}

impl Default for KdfParams {
    /// 64 MiB and three passes: about a quarter of a second on a laptop.
    fn default() -> Self {
        Self {
            memory_kib: 64 * 1024,
            passes: 3,
            lanes: 4,
        }
    }
}

impl KdfParams {
    /// A file cannot ask for so much memory or time that opening it hangs.
    fn within_reason(self) -> bool {
        self.memory_kib <= 1024 * 1024 && self.passes <= 32 && self.lanes <= 16
    }
}

/// A key wrapped by a password.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Wrapped {
    kdf: KdfParams,
    salt: String,
    key: Sealed,
}

const WRAP_CONTEXT: &[u8] = b"cipi-vault key v1";

fn derive(password: &str, salt: &[u8], params: KdfParams) -> Result<Key, VaultError> {
    if !params.within_reason() {
        return Err(VaultError::Format(
            "the key derivation asks for too much".to_owned(),
        ));
    }
    let bad = |e: argon2::Error| VaultError::Format(e.to_string());
    let costs = Params::new(
        params.memory_kib,
        params.passes,
        params.lanes,
        Some(KEY_LEN),
    )
    .map_err(bad)?;
    let mut out = Zeroizing::new([0_u8; KEY_LEN]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, costs)
        .hash_password_into(password.as_bytes(), salt, out.as_mut_slice())
        .map_err(bad)?;
    Ok(Key(out))
}

pub(crate) fn wrap(key: &Key, password: &str, kdf: KdfParams) -> Result<Wrapped, VaultError> {
    let mut salt = [0_u8; SALT_LEN];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    let outer = derive(password, &salt, kdf)?;
    Ok(Wrapped {
        kdf,
        salt: BASE64.encode(salt),
        key: seal(&outer, key.0.as_slice(), WRAP_CONTEXT)?,
    })
}

pub(crate) fn unwrap(wrapped: &Wrapped, password: &str) -> Result<Key, VaultError> {
    let salt = BASE64
        .decode(&wrapped.salt)
        .map_err(|_| VaultError::Damaged)?;
    let outer = derive(password, &salt, wrapped.kdf)?;
    let key = open(&outer, &wrapped.key, WRAP_CONTEXT).map_err(|_| VaultError::WrongPassword)?;
    Key::from_slice(&key)
}

/// What opens a vault, for the UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Protection {
    /// The key is in the system's secret store: whoever is signed in to this
    /// computer opens it.
    System,
    /// A master password is asked for.
    Password,
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const CHEAP: KdfParams = KdfParams {
        memory_kib: 64,
        passes: 1,
        lanes: 1,
    };

    #[test]
    fn opens_only_with_the_same_key_and_context() {
        let key = Key::random();
        let sealed = seal(&key, b"hello", b"a").unwrap();
        assert_eq!(open(&key, &sealed, b"a").unwrap().as_slice(), b"hello");
        assert!(matches!(
            open(&key, &sealed, b"b"),
            Err(VaultError::Damaged)
        ));
        assert!(matches!(
            open(&Key::random(), &sealed, b"a"),
            Err(VaultError::Damaged)
        ));
    }

    #[test]
    fn sealing_twice_never_gives_the_same_bytes() {
        let key = Key::random();
        assert_ne!(
            seal(&key, b"x", b"").unwrap(),
            seal(&key, b"x", b"").unwrap()
        );
    }

    #[test]
    fn a_changed_byte_is_found() {
        let key = Key::random();
        let mut sealed = seal(&key, b"hello", b"").unwrap();
        let mut data = BASE64.decode(&sealed.data).unwrap();
        if let Some(first) = data.first_mut() {
            *first ^= 1;
        }
        sealed.data = BASE64.encode(data);
        assert!(open(&key, &sealed, b"").is_err());
        sealed.nonce = BASE64.encode([0_u8; 3]);
        assert!(open(&key, &sealed, b"").is_err());
    }

    #[test]
    fn a_password_unwraps_what_it_wrapped() {
        let key = Key::random();
        let wrapped = wrap(&key, "correct horse", CHEAP).unwrap();
        assert_eq!(
            *unwrap(&wrapped, "correct horse").unwrap().to_text(),
            *key.to_text()
        );
        assert!(matches!(
            unwrap(&wrapped, "battery staple"),
            Err(VaultError::WrongPassword)
        ));
    }

    #[test]
    fn a_file_cannot_ask_for_unbounded_work() {
        let mut wrapped = wrap(&Key::random(), "pw", CHEAP).unwrap();
        wrapped.kdf.memory_kib = u32::MAX;
        assert!(matches!(unwrap(&wrapped, "pw"), Err(VaultError::Format(_))));
    }

    #[test]
    fn a_key_survives_as_text() {
        let key = Key::random();
        assert_eq!(
            *Key::from_text(&key.to_text()).unwrap().to_text(),
            *key.to_text()
        );
        assert!(Key::from_text("AAAA").is_err());
        assert!(Key::from_text("not base64 !").is_err());
    }
}
