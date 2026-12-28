use argon2::password_hash::{PasswordHash, PasswordHasher as _, PasswordVerifier as _, SaltString};
use argon2::{Algorithm as Kind, Argon2, Params, Version};
use serde::Deserialize;

use crate::error::CheckError;

/// How a password is hashed, as Laravel and PHP name them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Algorithm {
    /// `$2y$…`, what Laravel uses.
    Bcrypt,
    /// `$argon2id$…`
    Argon2id,
}

/// The hash of a password, with a salt of its own, that `password_verify()` and
/// `Hash::check()` accept. `rounds` is for bcrypt.
pub fn hash(password: &str, algorithm: Algorithm, rounds: u32) -> Result<String, CheckError> {
    let trouble = |e: String| CheckError::Local(e);
    match algorithm {
        Algorithm::Bcrypt => {
            if !(4..=15).contains(&rounds) {
                return Err(CheckError::Invalid(
                    "bcrypt takes from 4 to 15 rounds here.".to_owned(),
                ));
            }
            if password.len() > 72 {
                return Err(CheckError::Invalid(
                    "bcrypt only looks at the first 72 bytes of a password: this one is longer."
                        .to_owned(),
                ));
            }
            bcrypt::hash_with_result(password, rounds)
                .map(|parts| parts.format_for_version(bcrypt::Version::TwoY))
                .map_err(|e| trouble(e.to_string()))
        }
        Algorithm::Argon2id => {
            // What password_hash() uses: 64 MB, 4 passes, one thread.
            let params = Params::new(65536, 4, 1, None).map_err(|e| trouble(e.to_string()))?;
            let salt = SaltString::generate(&mut rand::rngs::OsRng);
            Argon2::new(Kind::Argon2id, Version::V0x13, params)
                .hash_password(password.as_bytes(), &salt)
                .map(|hash| hash.to_string())
                .map_err(|e| trouble(e.to_string()))
        }
    }
}

/// Whether a hash is of this password. It may take a second or two, as it is
/// meant to.
pub fn verify(password: &str, hash: &str) -> Result<bool, CheckError> {
    let hash = hash.trim();
    let unknown =
        || CheckError::Invalid("This is not a bcrypt or Argon2 hash of a password.".to_owned());
    if hash.starts_with("$2") {
        return bcrypt::verify(password, hash).map_err(|_| unknown());
    }
    if hash.starts_with("$argon2") {
        let parsed = PasswordHash::new(hash).map_err(|_| unknown())?;
        return match Argon2::default().verify_password(password.as_bytes(), &parsed) {
            Ok(()) => Ok(true),
            Err(argon2::password_hash::Error::Password) => Ok(false),
            Err(_) => Err(unknown()),
        };
    }
    Err(unknown())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn makes_what_php_makes() {
        let made = hash("secret", Algorithm::Bcrypt, 4).unwrap();
        assert!(made.starts_with("$2y$04$"), "{made}");
        assert!(verify("secret", &made).unwrap());
        assert!(!verify("Secret", &made).unwrap());

        let made = hash("secret", Algorithm::Argon2id, 0).unwrap();
        assert!(
            made.starts_with("$argon2id$v=19$m=65536,t=4,p=1$"),
            "{made}"
        );
        assert!(verify("secret", &made).unwrap());
        assert!(!verify("other", &made).unwrap());
    }

    #[test]
    fn reads_what_php_made() {
        // php -r 'echo password_hash("secret", PASSWORD_BCRYPT, ["cost" => 4]);'
        for hash in PHP_HASHES {
            assert!(verify("secret", hash).unwrap(), "{hash}");
            assert!(!verify("wrong", hash).unwrap(), "{hash}");
        }
    }

    #[test]
    fn says_no_to_what_it_cannot_do_well() {
        assert!(hash("a", Algorithm::Bcrypt, 3).is_err());
        assert!(hash("a", Algorithm::Bcrypt, 31).is_err());
        assert!(hash(&"a".repeat(73), Algorithm::Bcrypt, 4).is_err());
        assert!(verify("a", "5f4dcc3b5aa765d61d8327deb882cf99").is_err());
        assert!(verify("a", "$2y$04$short").is_err());
    }

    const PHP_HASHES: [&str; 2] = ["$2y$04$89lLrPPIl4i3syr.kE86EOmZr/op1vy6h/ULb1k3033enlYC9/5eW", "$argon2id$v=19$m=1024,t=1,p=1$Sk9MUmhvLkFmamVBUUg1dg$zNIkU2r2iiLmGSffsW/xkavviylQbOk7QyyD9YTN8Sc"];
}
