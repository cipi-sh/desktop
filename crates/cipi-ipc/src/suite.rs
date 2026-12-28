//! Wire types for the packages of the Cipi suites in a site (see
//! [`crate::Request::ListPackages`]). Field order is the contract.

use serde::{Deserialize, Serialize};

/// What to do with a package of a site.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageChange {
    /// Put it in, and set it up.
    Install,
    /// Move it to the latest version its constraint allows.
    Update,
    /// Take it out.
    Remove,
}

/// A package, the same for every site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageInfo {
    /// Its name in a request.
    pub id: String,
    /// Its name for Composer.
    pub composer: String,
    /// What a person calls it.
    pub title: String,
    /// What it does, in one line.
    pub summary: String,
    /// Where it is documented.
    pub docs: String,
    /// The projects it is for: `laravel`, `symfony`, `wordpress` or `php`.
    pub kind: String,
    /// The oldest PHP it runs on, such as `8.2`.
    pub php: String,
    /// Whether it is only for development.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub dev: bool,
    /// Its page in the application, such as `/larapilot`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// What it can do from the app.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub commands: Vec<PackageCommand>,
}

/// Something a package can do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageCommand {
    /// Its name in a request.
    pub id: String,
    /// What a person reads on the button.
    pub title: String,
}

/// The packages of one site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SitePackages {
    /// Site name.
    pub site: String,
    /// The packages made for this site, and any other it has.
    pub packages: Vec<SitePackage>,
}

/// A package as one site has it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SitePackage {
    /// The [`PackageInfo::id`].
    pub id: String,
    /// The version in the site; absent when it is not installed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Whether it is there only because another package needs it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub indirect: bool,
    /// Why it cannot be installed as the site is now.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocked: Option<String>,
    /// The names it waits for that have no value in the site's `.env`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unset: Vec<String>,
}
