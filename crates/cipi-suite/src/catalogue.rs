//! What the packages are.

/// The kind of project a package is made for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// A Laravel application.
    Laravel,
    /// A Symfony application.
    Symfony,
    /// A `WordPress` site.
    WordPress,
    /// Any project with a `composer.json`.
    Php,
}

impl Kind {
    /// The word for it on the wire.
    #[must_use]
    pub const fn id(self) -> &'static str {
        match self {
            Self::Laravel => "laravel",
            Self::Symfony => "symfony",
            Self::WordPress => "wordpress",
            Self::Php => "php",
        }
    }
}

/// The oldest PHP a package runs on, as major and minor.
pub type Php = (u8, u8);

/// When a [`Step`] is taken, by a path in the project.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum When {
    /// Every time.
    Always,
    /// Only when the path is there.
    There(&'static str),
    /// Only when the path is not there.
    Missing(&'static str),
}

/// What comes after Composer has put a package in, or updated it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// A command of the application's console: `artisan` or `bin/console`.
    Console(&'static [&'static str], When),
    /// Name the package in Laravel Boost's `boost.json`. Boost asks which
    /// packages may give skills to the agents, and without a terminal it takes
    /// none.
    TellBoost,
}

/// Something a package can do, run from the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Command {
    /// Its name in a request.
    pub id: &'static str,
    /// What a person reads on the button.
    pub title: &'static str,
    /// The arguments after `artisan` or `bin/console`.
    pub args: &'static [&'static str],
}

/// A package of a suite.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Package {
    /// Its name in a request, and in `cipi-local packages`.
    pub id: &'static str,
    /// Its name for Composer.
    pub composer: &'static str,
    /// What a person calls it.
    pub title: &'static str,
    /// What it does, in one line.
    pub summary: &'static str,
    /// Where it is documented.
    pub docs: &'static str,
    /// The projects it is for.
    pub kind: Kind,
    /// The oldest PHP it runs on.
    pub php: Php,
    /// Whether it is only for development.
    pub dev: bool,
    /// The Git repository Composer takes it from, when it is not on Packagist,
    /// with the version to ask for.
    pub from: Option<(&'static str, &'static str)>,
    /// Whether Composer may move the other packages to make room for it.
    pub moves_others: bool,
    /// The names it waits for in the environment file.
    pub env: &'static [&'static str],
    /// Its page in the application.
    pub page: Option<&'static str>,
    /// What follows its installation.
    pub setup: &'static [Step],
    /// What follows an update.
    pub refresh: &'static [Step],
    /// The files of the project that stop the application from starting once
    /// the package is gone.
    pub ties: &'static [&'static str],
    /// What it can do from the app.
    pub commands: &'static [Command],
}

impl Package {
    /// Whether it runs on this PHP.
    #[must_use]
    pub fn runs_on(&self, php: Php) -> bool {
        php >= self.php
    }

    /// Its command with this [`Command::id`].
    #[must_use]
    pub fn command(&self, id: &str) -> Option<&'static Command> {
        self.commands.iter().find(|c| c.id == id)
    }
}

const LARAPILOT_CONFIG: &str = ".larapilot/config.yaml";
const PARTITURA_CONFIG: &str = ".partitura/config.yaml";

/// Every package, in the order they are shown.
pub const PACKAGES: &[Package] = &[
    Package {
        id: "larapilot",
        composer: "andreapollastri/larapilot",
        title: "Larapilot",
        summary: "Specs, backlog and quality gates for the AI agents that write your Laravel app",
        docs: "https://larapilot.web.ap.it",
        kind: Kind::Laravel,
        php: (8, 1),
        dev: true,
        from: None,
        moves_others: false,
        env: &[],
        page: Some("/larapilot"),
        setup: &[
            Step::Console(&["larapilot:install"], When::Missing(LARAPILOT_CONFIG)),
            Step::Console(&["boost:install"], When::Missing("boost.json")),
            Step::TellBoost,
            Step::Console(&["larapilot:update"], When::Always),
        ],
        refresh: &[
            Step::TellBoost,
            Step::Console(&["larapilot:update"], When::There(LARAPILOT_CONFIG)),
        ],
        ties: &[],
        commands: &[Command {
            id: "doctor",
            title: "Check the setup",
            args: &["larapilot:doctor", "--human"],
        }],
    },
    Package {
        id: "partitura",
        composer: "andreapollastri/partitura",
        title: "Partitura",
        summary: "Specs, backlog and quality gates for the AI agents that write your Symfony app",
        docs: "https://partitura.web.ap.it",
        kind: Kind::Symfony,
        php: (8, 2),
        dev: true,
        from: None,
        moves_others: false,
        env: &[],
        page: Some("/partitura"),
        setup: &[
            Step::Console(&["partitura:update"], When::There(PARTITURA_CONFIG)),
            Step::Console(&["partitura:install"], When::Missing(PARTITURA_CONFIG)),
        ],
        refresh: &[Step::Console(
            &["partitura:update"],
            When::There(PARTITURA_CONFIG),
        )],
        ties: &[
            "config/routes/partitura.yaml",
            "config/packages/partitura.yaml",
        ],
        commands: &[Command {
            id: "doctor",
            title: "Check the setup",
            args: &["partitura:doctor", "--human"],
        }],
    },
    Package {
        id: "checkpoint",
        composer: "andreapollastri/checkpoint",
        title: "Checkpoint",
        summary: "A security scan of the code, the settings and the dependencies",
        docs: "https://checkpoint.web.ap.it",
        kind: Kind::Laravel,
        php: (8, 1),
        dev: true,
        from: None,
        moves_others: false,
        env: &[],
        page: None,
        setup: &[],
        refresh: &[],
        ties: &[],
        commands: &[Command {
            id: "scan",
            title: "Scan",
            args: &["checkpoint:scan"],
        }],
    },
    Package {
        id: "cipi-agent",
        composer: "cipi/agent",
        title: "Cipi Agent",
        summary: "Deploys from a webhook, a health check, and an MCP server for the app on its Cipi server",
        docs: "https://cipi.sh/docs/agent-install",
        kind: Kind::Laravel,
        php: (8, 3),
        dev: false,
        from: None,
        moves_others: false,
        env: &[],
        page: None,
        setup: &[],
        refresh: &[],
        ties: &[],
        commands: &[
            Command {
                id: "status",
                title: "Status",
                args: &["cipi:status"],
            },
            Command {
                id: "yml",
                title: "Check cipi.yml",
                args: &["cipi:yml", "validate"],
            },
        ],
    },
    Package {
        id: "cipi-cache",
        composer: "cipi/cache",
        title: "Cipi Cache",
        summary: "Clears the pages Cipi keeps when your content changes",
        docs: "https://cipi.sh/docs/page-cache",
        kind: Kind::Php,
        php: (8, 1),
        dev: false,
        from: None,
        moves_others: false,
        env: &[],
        page: None,
        setup: &[],
        refresh: &[],
        ties: &[],
        commands: &[],
    },
    Package {
        id: "cipi-sdk",
        composer: "cipi/sdk",
        title: "Cipi SDK",
        summary: "The Cipi API from PHP: apps, deploys, domains and databases of a server",
        docs: "https://cipi.sh/docs/php-sdk",
        kind: Kind::Php,
        php: (8, 2),
        dev: false,
        from: None,
        moves_others: false,
        env: &["CIPI_BASE_URL", "CIPI_TOKEN"],
        page: None,
        setup: &[],
        refresh: &[],
        ties: &[],
        commands: &[],
    },
    Package {
        id: "boogle-client",
        composer: "andreapollastri/boogle-client",
        title: "Boogle Client",
        summary: "Sends the errors of the app to your Boogle",
        docs: "https://github.com/andreapollastri/boogle-client",
        kind: Kind::Laravel,
        php: (8, 2),
        dev: false,
        from: None,
        // It asks for Guzzle 7, and a new Laravel comes with 8.
        moves_others: true,
        env: &["BOOGLE_KEY", "BOOGLE_PROJECT_KEY", "BOOGLE_SERVER"],
        page: None,
        setup: &[Step::Console(
            &["boogle:install"],
            When::Missing("config/boogle.php"),
        )],
        refresh: &[],
        ties: &[],
        commands: &[Command {
            id: "test",
            title: "Send a test",
            args: &["boogle:test"],
        }],
    },
    Package {
        id: "checkin-client",
        composer: "andreapollastri/checkin-client",
        title: "Checkin Client",
        summary: "Sign in to the app with your Checkin",
        docs: "https://github.com/andreapollastri/checkin-client",
        kind: Kind::Laravel,
        php: (8, 2),
        dev: false,
        from: Some((
            "https://github.com/andreapollastri/checkin-client",
            "dev-main",
        )),
        moves_others: false,
        env: &["CHECKIN_URL", "CHECKIN_CLIENT_ID", "CHECKIN_CLIENT_SECRET"],
        page: None,
        setup: &[Step::Console(
            &["checkin:install"],
            When::Missing("config/checkin.php"),
        )],
        refresh: &[],
        ties: &[],
        commands: &[Command {
            id: "status",
            title: "Status",
            args: &["checkin:status"],
        }],
    },
    Package {
        id: "cache-wp",
        composer: "cipi/cache-wp",
        title: "Cipi Cache for WordPress",
        summary: "Clears the pages Cipi keeps when you publish",
        docs: "https://cipi.sh/docs/page-cache",
        kind: Kind::WordPress,
        php: (8, 1),
        dev: false,
        from: None,
        moves_others: false,
        env: &[],
        page: None,
        setup: &[],
        refresh: &[],
        ties: &[],
        commands: &[],
    },
];

/// The folder of the `WordPress` plugin, under `wp-content/plugins`.
pub(crate) const WP_PLUGIN: &str = "cipi-cache";
/// The plugin's latest release.
pub(crate) const WP_ZIP: &str =
    "https://github.com/cipi-sh/cache-wp/releases/latest/download/cipi-cache.zip";

/// The package with this [`Package::id`], or this Composer name.
#[must_use]
pub fn package(id: &str) -> Option<&'static Package> {
    PACKAGES
        .iter()
        .find(|p| p.id == id || p.composer.eq_ignore_ascii_case(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_package_can_be_told_from_the_others() {
        for (at, one) in PACKAGES.iter().enumerate() {
            assert_eq!(package(one.id), Some(one));
            assert_eq!(package(one.composer), Some(one));
            assert!(PACKAGES
                .iter()
                .skip(at + 1)
                .all(|p| p.id != one.id && p.composer != one.composer));
            assert!(one.docs.starts_with("https://"), "{}", one.id);
            assert!(!one.summary.ends_with('.'), "{}", one.id);
        }
        assert_eq!(package("laravel/framework"), None);
    }

    #[test]
    fn a_command_is_one_of_the_package() {
        for package in PACKAGES {
            for command in package.commands {
                let own = command.args.first().is_some_and(|name| {
                    name.split(':')
                        .next()
                        .is_some_and(|space| package.composer.contains(space.trim_end_matches('s')))
                });
                assert!(own, "{} runs {:?}", package.id, command.args);
            }
        }
    }
}
