//! One-time codes: RFC 6238 over HMAC-SHA-1, SHA-256 or SHA-512, from the
//! `otpauth://` link of a QR code or the Base32 key printed under it.

use hmac::digest::KeyInit;
use hmac::{Hmac, Mac};
use serde::Serialize;
use sha1::Sha1;
use sha2::{Sha256, Sha512};
use zeroize::Zeroizing;

use crate::error::VaultError;

const HELP: &str = "This is not a two-factor secret. Paste the setup key (letters A to Z and digits 2 to 7) or the otpauth:// link of the QR code.";

/// The hash of a code generator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Algorithm {
    #[default]
    Sha1,
    Sha256,
    Sha512,
}

/// A generator of one-time codes.
#[derive(Clone)]
pub struct Totp {
    secret: Zeroizing<Vec<u8>>,
    algorithm: Algorithm,
    digits: u32,
    period: u64,
}

impl std::fmt::Debug for Totp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Totp")
            .field("algorithm", &self.algorithm)
            .field("digits", &self.digits)
            .field("period", &self.period)
            .finish_non_exhaustive()
    }
}

/// A code and how long it is good for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Code {
    /// The digits, zeros in front included.
    pub code: String,
    /// Seconds until the next one, at least 1.
    pub seconds_left: u64,
    /// Seconds each code lasts.
    pub period: u64,
}

/// `text` from Base32 (RFC 4648), as people paste it: any case, with spaces,
/// hyphens and padding or without.
fn base32(text: &str) -> Option<Zeroizing<Vec<u8>>> {
    let mut out = Zeroizing::new(Vec::with_capacity(text.len()));
    let (mut buffer, mut bits) = (0_u32, 0_u32);
    for c in text.trim_end_matches('=').chars() {
        let value = match c.to_ascii_uppercase() {
            ' ' | '-' | '\t' | '\n' | '\r' | '\u{a0}' => continue,
            c @ 'A'..='Z' => c as u32 - 'A' as u32,
            c @ '2'..='7' => c as u32 - '2' as u32 + 26,
            _ => return None,
        };
        buffer = (buffer << 5) | value;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(u8::try_from((buffer >> bits) & 0xff).ok()?);
            buffer &= (1 << bits) - 1;
        }
    }
    Some(out)
}

/// `%41+b` as `A b`, leaving alone what is not a valid escape.
pub(crate) fn percent_decode(text: &str) -> String {
    let mut out = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        let hex = |b: Option<u8>| b.and_then(|b| char::from(b).to_digit(16));
        if byte == b'%' {
            let mut ahead = bytes.clone();
            if let (Some(high), Some(low)) = (hex(ahead.next()), hex(ahead.next())) {
                out.push(u8::try_from(high * 16 + low).unwrap_or(b'?'));
                bytes = ahead;
                continue;
            }
        }
        out.push(if byte == b'+' { b' ' } else { byte });
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hmac<M: Mac + KeyInit>(key: &[u8], message: &[u8]) -> Option<Vec<u8>> {
    let mut mac = <M as Mac>::new_from_slice(key).ok()?;
    mac.update(message);
    Some(mac.finalize().into_bytes().to_vec())
}

/// `text` with what a link cannot hold escaped.
fn percent_encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                char::from(byte).to_string()
            }
            byte => format!("%{byte:02X}"),
        })
        .collect()
}

/// `secret` as an `otpauth://` link, which says what it is wherever it ends up.
/// One that is a link already stays as it is.
pub(crate) fn link_of(label: &str, secret: &str) -> String {
    let secret = secret.trim();
    if is_link(secret) {
        return secret.to_owned();
    }
    let key: String = secret.split([' ', '-', '=']).collect();
    format!(
        "otpauth://totp/{}?secret={key}",
        percent_encode(label.trim())
    )
}

/// Whether `text` is the link of a QR code for two-factor sign-in.
pub(crate) fn is_link(text: &str) -> bool {
    text.trim()
        .get(..10)
        .is_some_and(|start| start.eq_ignore_ascii_case("otpauth://"))
}

impl Totp {
    /// Reads what a site gives when two-factor sign-in is set up.
    pub fn parse(text: &str) -> Result<Self, VaultError> {
        let bad = || VaultError::Invalid(HELP.to_owned());
        let text = text.trim();
        let mut totp = Self {
            secret: Zeroizing::default(),
            algorithm: Algorithm::default(),
            digits: 6,
            period: 30,
        };
        if is_link(text) {
            let rest = text.get(10..).unwrap_or_default();
            if !rest
                .get(..4)
                .is_some_and(|kind| kind.eq_ignore_ascii_case("totp"))
            {
                return Err(VaultError::Invalid(
                    "Only codes that change with time work here, and this link is of another kind."
                        .to_owned(),
                ));
            }
            let query = rest.split_once('?').map_or("", |(_, query)| query);
            for (name, value) in query.split('&').filter_map(|pair| pair.split_once('=')) {
                let value = Zeroizing::new(percent_decode(value));
                match name.to_ascii_lowercase().as_str() {
                    "secret" => totp.secret = base32(&value).ok_or_else(bad)?,
                    "digits" => totp.digits = value.trim().parse().map_err(|_| bad())?,
                    "period" => totp.period = value.trim().parse().map_err(|_| bad())?,
                    "algorithm" => {
                        totp.algorithm = match value.to_ascii_uppercase().as_str() {
                            "SHA1" | "SHA-1" | "" => Algorithm::Sha1,
                            "SHA256" | "SHA-256" => Algorithm::Sha256,
                            "SHA512" | "SHA-512" => Algorithm::Sha512,
                            _ => return Err(bad()),
                        }
                    }
                    _ => {}
                }
            }
        } else {
            totp.secret = base32(text).ok_or_else(bad)?;
        }
        if totp.secret.len() < 5
            || !(6..=10).contains(&totp.digits)
            || !(5..=3600).contains(&totp.period)
        {
            return Err(bad());
        }
        Ok(totp)
    }

    /// The code at `now` (Unix seconds).
    #[must_use]
    pub fn at(&self, now: u64) -> Code {
        let message = (now / self.period).to_be_bytes();
        let digest = match self.algorithm {
            Algorithm::Sha1 => hmac::<Hmac<Sha1>>(&self.secret, &message),
            Algorithm::Sha256 => hmac::<Hmac<Sha256>>(&self.secret, &message),
            Algorithm::Sha512 => hmac::<Hmac<Sha512>>(&self.secret, &message),
        }
        .unwrap_or_default();
        let offset = usize::from(digest.last().copied().unwrap_or_default() & 0x0f);
        let word = digest
            .get(offset..offset + 4)
            .and_then(|bytes| <[u8; 4]>::try_from(bytes).ok())
            .map_or(0, u32::from_be_bytes)
            & 0x7fff_ffff;
        let code = u64::from(word) % 10_u64.pow(self.digits);
        Code {
            code: format!("{code:0width$}", width = self.digits as usize),
            seconds_left: self.period - now % self.period,
            period: self.period,
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const SHA1_KEY: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const SHA256_KEY: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====";
    const SHA512_KEY: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA=";

    #[test]
    fn rfc_6238_appendix_b() {
        for (time, sha1, sha256, sha512) in [
            (59, "94287082", "46119246", "90693936"),
            (1_111_111_109, "07081804", "68084774", "25091201"),
            (1_111_111_111, "14050471", "67062674", "99943326"),
            (1_234_567_890, "89005924", "91819424", "93441116"),
            (2_000_000_000, "69279037", "90698825", "38618901"),
            (20_000_000_000, "65353130", "77737706", "47863826"),
        ] {
            for (algorithm, key, expected) in [
                ("SHA1", SHA1_KEY, sha1),
                ("SHA256", SHA256_KEY, sha256),
                ("SHA512", SHA512_KEY, sha512),
            ] {
                let link = format!(
                    "otpauth://totp/Example:me?secret={key}&algorithm={algorithm}&digits=8&period=30"
                );
                let code = Totp::parse(&link).unwrap().at(time);
                assert_eq!(code.code, expected, "{algorithm} at {time}");
            }
        }
    }

    #[test]
    fn base32_as_in_rfc_4648_and_as_people_paste_it() {
        for (text, expected) in [
            ("", ""),
            ("MY======", "f"),
            ("MZXQ====", "fo"),
            ("MZXW6===", "foo"),
            ("MZXW6YQ=", "foob"),
            ("MZXW6YTB", "fooba"),
            ("mzxw 6ytb-oi", "foobar"),
        ] {
            assert_eq!(base32(text).unwrap().as_slice(), expected.as_bytes());
        }
        assert!(base32("MZXW1").is_none());
    }

    #[test]
    fn a_key_written_as_a_link_makes_the_same_codes() {
        let key = " gezd-gnbv gy3t qojq gezd gnbv gy3t qojq==";
        let link = link_of("Backup & co", key);
        assert_eq!(
            link,
            "otpauth://totp/Backup%20%26%20co?secret=gezdgnbvgy3tqojqgezdgnbvgy3tqojq"
        );
        assert_eq!(
            Totp::parse(&link).unwrap().at(59),
            Totp::parse(key).unwrap().at(59)
        );
        assert_eq!(link_of("x", &link), link);
    }

    #[test]
    fn a_plain_key_uses_what_every_site_uses() {
        let totp = Totp::parse(" gezd gnbv gy3t qojq gezd gnbv gy3t qojq ").unwrap();
        let code = totp.at(59);
        assert_eq!(code.code, "287082");
        assert_eq!((code.seconds_left, code.period), (1, 30));
        assert_eq!(totp.at(60).seconds_left, 30);
    }

    #[test]
    fn links_are_read_with_escapes_and_any_case() {
        let link = format!(
            "OTPAUTH://TOTP/ACME%20Co:jo%40example.com?Secret={}&issuer=ACME+Co&period=60",
            SHA256_KEY.replace('=', "%3D")
        );
        assert_eq!(Totp::parse(&link).unwrap().at(0).period, 60);
    }

    #[test]
    fn what_is_not_a_secret_is_refused() {
        for text in [
            "",
            "123456",
            "otpauth://totp/x",
            "otpauth://totp/x?secret=0000",
            "otpauth://hotp/x?secret=GEZDGNBVGY3TQOJQ&counter=1",
            "otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&digits=99",
            "otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&period=0",
            "otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&algorithm=MD5",
            "héllo",
        ] {
            assert!(Totp::parse(text).is_err(), "{text}");
        }
    }

    #[test]
    fn debug_never_shows_the_key() {
        let shown = format!("{:?}", Totp::parse(SHA1_KEY).unwrap());
        assert!(!shown.contains("secret"), "{shown}");
    }

    #[test]
    fn escapes_that_are_not_escapes_stay() {
        assert_eq!(percent_decode("a%20b+c%zz%4"), "a b c%zz%4");
    }
}
