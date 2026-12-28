use std::time::Duration;

use serde::Serialize;
use sha2::{Digest, Sha256};
use x509_parser::extensions::GeneralName;
use x509_parser::prelude::{FromDer, X509Certificate};
use x509_parser::public_key::PublicKey;

use crate::error::{explain, CheckError};
use crate::page::Local;
use cipi_core::network::ResolvedProxy;

/// What a certificate says. Dates are Unix seconds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Certificate {
    /// The name in the subject, when it has one.
    pub subject: Option<String>,
    /// The organisation that signed it, or its name.
    pub issuer: String,
    /// The names it is for.
    pub names: Vec<String>,
    /// Valid from.
    pub from: i64,
    /// Valid until.
    pub until: i64,
    /// `RSA 2048`, `EC 256`…
    pub key: String,
    /// Its fingerprint, in hexadecimal.
    pub sha256: String,
    /// Whether this computer accepts it for the name it was asked of.
    pub trusted: bool,
    /// Why not, in words.
    pub problem: Option<String>,
}

impl Certificate {
    /// Reads a certificate in DER. It says nothing of who trusts it.
    pub(crate) fn read(der: &[u8]) -> Option<Self> {
        let (_, cert) = X509Certificate::from_der(der).ok()?;
        let first = |values: Vec<&str>| values.first().map(|v| (*v).to_owned());
        let names = cert
            .subject_alternative_name()
            .ok()
            .flatten()
            .map(|names| {
                names
                    .value
                    .general_names
                    .iter()
                    .filter_map(|name| match name {
                        GeneralName::DNSName(dns) => Some((*dns).to_owned()),
                        GeneralName::IPAddress(bytes) => address(bytes),
                        _ => None,
                    })
                    .collect()
            })
            .unwrap_or_default();
        let issuer = cert.issuer();
        let organisation = issuer.iter_organization().filter_map(|a| a.as_str().ok());
        let common = issuer.iter_common_name().filter_map(|a| a.as_str().ok());
        let key = cert.public_key();
        Some(Self {
            subject: first(
                cert.subject()
                    .iter_common_name()
                    .filter_map(|a| a.as_str().ok())
                    .collect(),
            ),
            issuer: first(organisation.collect())
                .or_else(|| first(common.collect()))
                .unwrap_or_else(|| issuer.to_string()),
            names,
            from: cert.validity().not_before.timestamp(),
            until: cert.validity().not_after.timestamp(),
            key: match key.parsed() {
                Ok(PublicKey::RSA(rsa)) => format!("RSA {}", rsa.key_size()),
                Ok(PublicKey::EC(point)) => format!("EC {}", point.key_size()),
                _ => key.algorithm.algorithm.to_id_string(),
            },
            sha256: hex::encode(Sha256::digest(der)),
            trusted: true,
            problem: None,
        })
    }
}

fn address(bytes: &[u8]) -> Option<String> {
    if let Ok(four) = <[u8; 4]>::try_from(bytes) {
        return Some(std::net::Ipv4Addr::from(four).to_string());
    }
    <[u8; 16]>::try_from(bytes)
        .ok()
        .map(|sixteen| std::net::Ipv6Addr::from(sixteen).to_string())
}

/// The certificate `host` shows on `port`, also when it is one to refuse: then
/// it says why. Nothing is sent to a host whose certificate is refused but a
/// request for its first page.
pub async fn certificate_at(
    host: &str,
    port: u16,
    proxy: &ResolvedProxy,
    local: Option<&Local>,
) -> Result<Certificate, CheckError> {
    let url = url::Url::parse(&format!("https://{host}:{port}/"))
        .map_err(|_| CheckError::Invalid(format!("{host} is not the name of a host.")))?;
    let shown = url.host_str().unwrap_or(host).to_owned();
    let request = |checked: bool| {
        let url = url.clone();
        let shown = shown.clone();
        async move {
            let client = crate::page::client(proxy, local, Duration::from_secs(20), |builder| {
                builder.danger_accept_invalid_certs(!checked)
            })?;
            let reply = client
                .head(url)
                .send()
                .await
                .map_err(|e| explain(&e, &shown))?;
            reply
                .extensions()
                .get::<reqwest::tls::TlsInfo>()
                .and_then(|tls| tls.peer_certificate())
                .and_then(Certificate::read)
                .ok_or_else(|| {
                    CheckError::Local(format!("The certificate of {shown} cannot be read."))
                })
        }
    };
    match request(true).await {
        Err(CheckError::Certificate(problem)) => {
            let mut found = request(false).await?;
            found.trusted = false;
            found.problem = Some(problem);
            Ok(found)
        }
        other => other,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::testing::{self_signed, SecureServer};

    #[test]
    fn reads_who_signed_and_for_what() {
        let (der, _) = self_signed(&["shop.test", "*.shop.test", "127.0.0.1"]);
        let read = Certificate::read(&der).unwrap();
        assert_eq!(read.names, ["shop.test", "*.shop.test", "127.0.0.1"]);
        assert_eq!(read.key, "EC 256");
        assert!(read.until > read.from);
        assert_eq!(read.sha256.len(), 64);
        assert!(Certificate::read(b"nothing").is_none());
    }

    #[tokio::test]
    async fn shows_a_refused_certificate_and_says_why() {
        let server = SecureServer::start(&["localhost"]).await;
        let found = certificate_at("localhost", server.port, &ResolvedProxy::off(), None)
            .await
            .unwrap();
        assert!(!found.trusted);
        assert!(found.problem.unwrap().contains("localhost"));
        assert_eq!(found.names, ["localhost"]);

        let local = Local {
            tld: "localhost".to_owned(),
            authority: Some(server.pem.clone()),
        };
        let known = certificate_at(
            "localhost",
            server.port,
            &ResolvedProxy::off(),
            Some(&local),
        )
        .await
        .unwrap();
        assert!(known.trusted, "{:?}", known.problem);
    }

    #[tokio::test]
    async fn a_closed_port_is_not_a_certificate_problem() {
        let error = certificate_at("127.0.0.1", 1, &ResolvedProxy::off(), None)
            .await
            .unwrap_err();
        assert_eq!(error.code(), "unreachable_host");
    }
}
