//! `cipi-local packages`: the packages of the Cipi suites in the sites. The list
//! is one request; every other action is a job of the daemon, followed the way
//! [`crate::tinker_cmd`] follows a run.

use std::process::ExitCode;

use cipi_ipc::{PackageChange, PackageInfo, Request, SitePackage, SitePackages};

use crate::cli::PackagesAction;
use crate::tinker_cmd::{site_here, submit_and_follow};

/// Run `cipi-local packages install`, `update`, `remove` or `run`.
pub async fn run(action: &PackagesAction, json: bool) -> ExitCode {
    let named = match action {
        PackagesAction::List { site }
        | PackagesAction::Install { site, .. }
        | PackagesAction::Update { site, .. }
        | PackagesAction::Remove { site, .. }
        | PackagesAction::Run { site, .. } => site.clone(),
    };
    let site = match named {
        Some(name) => name,
        None => match site_here(json).await {
            Ok(Some(name)) => name,
            Ok(None) => {
                eprintln!("cipi: {}", crate::t!("cli-packages-no-site-here"));
                return ExitCode::from(2);
            }
            Err(code) => return code,
        },
    };
    submit_and_follow(&request(action, site), json).await
}

/// The request of an action on `site`.
fn request(action: &PackagesAction, site: String) -> Request {
    let change = |package: &str, change| Request::ChangePackage {
        site: site.clone(),
        package: package.to_owned(),
        change,
    };
    match action {
        PackagesAction::List { .. } => Request::ListPackages { site: Some(site) },
        PackagesAction::Install { package, .. } => change(package, PackageChange::Install),
        PackagesAction::Update { package, .. } => change(package, PackageChange::Update),
        PackagesAction::Remove { package, .. } => change(package, PackageChange::Remove),
        PackagesAction::Run {
            package, command, ..
        } => Request::RunPackageCommand {
            site: site.clone(),
            package: package.clone(),
            command: command.clone(),
        },
    }
}

/// The packages of each site, one block per site.
#[must_use]
pub fn format_packages(packages: &[PackageInfo], sites: &[SitePackages]) -> String {
    if sites.iter().all(|s| s.packages.is_empty()) {
        return crate::t!("cli-packages-none");
    }
    let width = packages.iter().map(|p| p.id.len()).max().unwrap_or(0);
    let mut out = Vec::new();
    for site in sites.iter().filter(|s| !s.packages.is_empty()) {
        if !out.is_empty() {
            out.push(String::new());
        }
        out.push(site.site.clone());
        for one in &site.packages {
            let info = packages.iter().find(|p| p.id == one.id);
            out.push(format!("  {:<width$}  {}", one.id, state_of(one, info)));
        }
    }
    out.join("\n")
}

fn state_of(one: &SitePackage, info: Option<&PackageInfo>) -> String {
    let Some(version) = &one.version else {
        let none = crate::t!("cli-packages-not-installed");
        return match &one.blocked {
            Some(why) => format!("{none} ({why})"),
            None => none,
        };
    };
    let mut parts = vec![version.clone()];
    if one.indirect {
        parts.push(crate::t!("cli-packages-indirect"));
    }
    if !one.unset.is_empty() {
        parts.push(crate::t!(
            "cli-packages-unset",
            names = one.unset.join(", ")
        ));
    }
    let commands: Vec<&str> = info
        .iter()
        .flat_map(|i| i.commands.iter().map(|c| c.id.as_str()))
        .collect();
    if !commands.is_empty() {
        parts.push(crate::t!(
            "cli-packages-commands",
            names = commands.join(", ")
        ));
    }
    parts.join("; ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use cipi_ipc::PackageCommand;

    fn info(id: &str, commands: &[&str]) -> PackageInfo {
        PackageInfo {
            id: id.into(),
            composer: format!("a/{id}"),
            title: id.into(),
            summary: String::new(),
            docs: String::new(),
            kind: "laravel".into(),
            php: "8.2".into(),
            dev: false,
            page: None,
            commands: commands
                .iter()
                .map(|c| PackageCommand {
                    id: (*c).to_owned(),
                    title: (*c).to_owned(),
                })
                .collect(),
        }
    }

    fn one(id: &str, version: Option<&str>) -> SitePackage {
        SitePackage {
            id: id.into(),
            version: version.map(str::to_owned),
            indirect: false,
            blocked: None,
            unset: vec![],
        }
    }

    #[test]
    fn the_list_says_what_each_site_has() {
        let packages = [
            info("larapilot", &["doctor"]),
            info("sdk", &[]),
            info("b", &[]),
        ];
        let sites = [
            SitePackages {
                site: "blog".into(),
                packages: vec![
                    one("larapilot", Some("6.2.1")),
                    SitePackage {
                        indirect: true,
                        unset: vec!["CIPI_TOKEN".into()],
                        ..one("sdk", Some("1.26"))
                    },
                    SitePackage {
                        blocked: Some("needs PHP 8.2".into()),
                        ..one("b", None)
                    },
                ],
            },
            SitePackages {
                site: "empty".into(),
                packages: vec![],
            },
        ];
        assert_eq!(
            format_packages(&packages, &sites),
            "blog\n\
             \x20 larapilot  6.2.1; commands: doctor\n\
             \x20 sdk        1.26; needed by another package; set in .env: CIPI_TOKEN\n\
             \x20 b          not installed (needs PHP 8.2)"
        );
        assert!(format_packages(&packages, &[]).contains("no site here"));
    }

    #[test]
    fn an_action_becomes_its_request() {
        let action = PackagesAction::Remove {
            package: "larapilot".into(),
            site: None,
        };
        assert_eq!(
            request(&action, "blog".into()),
            Request::ChangePackage {
                site: "blog".into(),
                package: "larapilot".into(),
                change: PackageChange::Remove,
            }
        );
    }
}
