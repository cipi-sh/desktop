use std::path::PathBuf;

use crate::secret::Secret;

/// A server to connect to, with the way to get there.
#[derive(Debug, Clone)]
pub struct Target {
    /// The host name or address.
    pub host: String,
    /// The port.
    pub port: u16,
    /// The user to sign in as.
    pub username: String,
    /// How to sign in.
    pub auth: Auth,
    /// The server to go through first, which may need another in turn.
    pub jump: Option<Box<Target>>,
}

impl Target {
    /// A server reached directly.
    pub fn new(
        host: impl Into<String>,
        port: u16,
        username: impl Into<String>,
        auth: Auth,
    ) -> Self {
        Self {
            host: host.into(),
            port,
            username: username.into(),
            auth,
            jump: None,
        }
    }

    /// The same server, reached through `jump`.
    #[must_use]
    pub fn through(mut self, jump: Target) -> Self {
        self.jump = Some(Box::new(jump));
        self
    }

    /// The servers to sign in to, in order, this one last.
    #[must_use]
    pub fn route(&self) -> Vec<&Target> {
        let mut route = vec![self];
        let mut next = self.jump.as_deref();
        while let Some(hop) = next {
            route.push(hop);
            next = hop.jump.as_deref();
        }
        route.reverse();
        route
    }
}

/// How to sign in to a server.
#[derive(Debug, Clone)]
pub enum Auth {
    /// What `ssh` does unasked: the keys of the running SSH agent, then the
    /// user's own key files.
    Agent {
        /// The agent's socket; `None` is `SSH_AUTH_SOCK`.
        socket: Option<PathBuf>,
        /// The key files, in order; missing ones are skipped.
        files: Vec<PathBuf>,
    },
    /// A password; an empty one is asked for.
    Password(Secret),
    /// A private key.
    Key {
        /// What to call it when its passphrase is asked for.
        name: String,
        /// The key in OpenSSH, PEM, PKCS#8 or PPK form.
        private_key: Secret,
        /// Its passphrase; asked for when the key needs one and this is empty.
        passphrase: Secret,
    },
    /// A private key read from a file when connecting.
    KeyFile {
        /// The path; `~` is the home.
        path: String,
        /// Its passphrase, as for [`Auth::Key`].
        passphrase: Secret,
    },
}

impl Auth {
    /// The agent of `SSH_AUTH_SOCK`, then the usual files of `~/.ssh`.
    #[must_use]
    pub fn agent() -> Self {
        let files = std::env::home_dir().map_or_else(Vec::new, |home| {
            ["id_ed25519", "id_ecdsa", "id_rsa"]
                .map(|name| home.join(".ssh").join(name))
                .to_vec()
        });
        Self::Agent {
            socket: None,
            files,
        }
    }

    /// The method's name in the protocol.
    #[must_use]
    pub fn method(&self) -> &'static str {
        match self {
            Self::Agent { .. } | Self::Key { .. } | Self::KeyFile { .. } => "publickey",
            Self::Password(_) => "password",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_route_goes_from_the_first_hop_to_the_server() {
        let bastion = Target::new("bastion", 22, "ops", Auth::agent());
        let inner = Target::new("inner", 22, "ops", Auth::agent()).through(bastion);
        let web = Target::new("web", 22, "deploy", Auth::agent()).through(inner);
        let hosts: Vec<_> = web.route().iter().map(|t| t.host.clone()).collect();
        assert_eq!(hosts, ["bastion", "inner", "web"]);
    }

    #[test]
    fn debug_never_shows_a_secret() {
        let target = Target::new("web", 22, "deploy", Auth::Password("hunter2".into()));
        assert!(!format!("{target:?}").contains("hunter2"));
    }
}
