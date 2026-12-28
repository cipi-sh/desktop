use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use cipi_config::Config;
use cipi_core::network::{
    from_env_lookup, parse_env_file, resolve, scrub, OutboundProxyMode, ProxyUrl, ResolveInput,
    ResolvedProxy, SHIM_ENV_NAMES,
};
use cipi_platform::SystemProxySource;

use crate::error::{ErrorKind, RemoteError};
use crate::USER_AGENT;

const RESOLVE_TTL: Duration = Duration::from_secs(60);

struct Built {
    at: Instant,
    proxy: ResolvedProxy,
    client: reqwest::Client,
}

/// The way out to the servers: one HTTP client that follows the proxy settings
/// of `cipi.toml`, as the daemon's own downloads do. The settings are read
/// again every minute, so a VPN or a change in Settings applies by itself.
pub struct Network {
    config: PathBuf,
    daemon_env: PathBuf,
    source: Arc<dyn SystemProxySource + Send + Sync>,
    env: fn(&str) -> Option<String>,
    built: Mutex<Option<Built>>,
}

impl Network {
    /// `config` is `cipi.toml`. `daemon_env` is the `network.env` the daemon
    /// writes: in system mode it knows the proxy of the login shell, which an
    /// app started from the Dock does not see.
    pub fn new(
        config: PathBuf,
        daemon_env: PathBuf,
        source: Arc<dyn SystemProxySource + Send + Sync>,
        env: fn(&str) -> Option<String>,
    ) -> Self {
        Self {
            config,
            daemon_env,
            source,
            env,
            built: Mutex::new(None),
        }
    }

    /// The proxy to use now. Reads files and the system's settings, so it may
    /// block.
    pub fn resolved(&self) -> ResolvedProxy {
        let config = Config::load(&self.config).unwrap_or_default();
        let network = &config.network;
        let system = network.mode == OutboundProxyMode::System;
        let env = from_env_lookup(&|name| (self.env)(name));
        let os = system.then(|| self.source.read()).flatten();
        let written = system
            .then(|| std::fs::read_to_string(&self.daemon_env).ok())
            .flatten()
            .map(|text| parse_env_file(&text, &SHIM_ENV_NAMES));
        let shell = written.map(|pairs| {
            from_env_lookup(&|name| {
                pairs
                    .iter()
                    .find(|(key, _)| key == name)
                    .map(|(_, value)| value.clone())
            })
        });
        resolve(&ResolveInput {
            mode: network.mode,
            manual_http: network.http_proxy.as_ref(),
            manual_https: network.https_proxy.as_ref(),
            user_bypass: &network.no_proxy,
            tld: config.tld.as_str(),
            env: &env,
            os: os.as_ref().map(|reading| (self.source.kind(), reading)),
            login_shell: shell.as_ref(),
        })
    }

    /// The HTTP client for the servers. May block, like [`Self::resolved`].
    pub fn client(&self) -> Result<reqwest::Client, RemoteError> {
        let mut built = self.built.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(b) = built.as_ref().filter(|b| b.at.elapsed() < RESOLVE_TTL) {
            return Ok(b.client.clone());
        }
        let proxy = self.resolved();
        let client = match built.take() {
            Some(b) if b.proxy == proxy => b.client,
            _ => build(&proxy)?,
        };
        *built = Some(Built {
            at: Instant::now(),
            proxy,
            client: client.clone(),
        });
        Ok(client)
    }
}

/// A client that trusts the system's certificates and Mozilla's, never skips
/// their check, and never follows a redirect: the token goes to the address the
/// user typed and nowhere else.
pub(crate) fn build(proxy: &ResolvedProxy) -> Result<reqwest::Client, RemoteError> {
    let urls: Vec<&ProxyUrl> = proxy.http.iter().chain(proxy.https.iter()).collect();
    through(reqwest::Client::builder(), proxy)
        .and_then(reqwest::ClientBuilder::build)
        .map_err(|e| {
            RemoteError::new(
                ErrorKind::Local,
                format!(
                    "The proxy in Settings cannot be used: {}",
                    scrub(&e.to_string(), &urls)
                ),
            )
        })
}

/// What every client of the app has in common: its name, the proxy of the
/// settings, and no redirect followed by itself.
pub fn through(
    builder: reqwest::ClientBuilder,
    proxy: &ResolvedProxy,
) -> Result<reqwest::ClientBuilder, reqwest::Error> {
    let bypass = reqwest::NoProxy::from_string(&proxy.bypass.join(","));
    let mut builder = builder
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy();
    if let Some(url) = &proxy.http {
        builder = builder.proxy(reqwest::Proxy::http(url.as_str())?.no_proxy(bypass.clone()));
    }
    if let Some(url) = &proxy.https {
        builder = builder.proxy(reqwest::Proxy::https(url.as_str())?.no_proxy(bypass));
    }
    Ok(builder)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use cipi_core::network::{ProxySource, SystemProxy};
    use cipi_platform::FakeSystemProxySource;

    fn network(dir: &std::path::Path, os: Option<&str>) -> Network {
        let reading = os.map(|url| SystemProxy {
            https: ProxyUrl::parse(url).ok(),
            ..SystemProxy::default()
        });
        Network::new(
            dir.join("cipi.toml"),
            dir.join("network.env"),
            Arc::new(FakeSystemProxySource {
                reading,
                kind: ProxySource::GnomeSettings,
            }),
            |_| None,
        )
    }

    fn via(network: &Network) -> Option<String> {
        network.resolved().https.map(|u| u.as_str().to_owned())
    }

    #[test]
    fn follows_the_settings_of_the_app() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(via(&network(dir.path(), None)), None);
        assert_eq!(
            via(&network(dir.path(), Some("proxy.example.com:3128"))).as_deref(),
            Some("http://proxy.example.com:3128")
        );

        std::fs::write(
            dir.path().join("network.env"),
            "https_proxy=http://shell.example.com:8080\n",
        )
        .unwrap();
        assert_eq!(
            via(&network(dir.path(), None)).as_deref(),
            Some("http://shell.example.com:8080")
        );

        let mut config = Config::default();
        config.network.mode = OutboundProxyMode::Manual;
        config.network.http_proxy = ProxyUrl::parse("http://manual.example.com:3128").ok();
        config.network.no_proxy = vec!["vps.example.com".to_owned()];
        config.save(&dir.path().join("cipi.toml")).unwrap();
        let resolved = network(dir.path(), Some("proxy.example.com:3128")).resolved();
        assert_eq!(resolved.https.unwrap().host(), "manual.example.com");
        assert!(resolved.bypass.iter().any(|b| b == "vps.example.com"));

        config.network.mode = OutboundProxyMode::Off;
        config.save(&dir.path().join("cipi.toml")).unwrap();
        let off = network(dir.path(), Some("proxy.example.com:3128"));
        assert_eq!(via(&off), None);
        assert!(off.client().is_ok());
        assert!(off.client().is_ok());
    }
}
