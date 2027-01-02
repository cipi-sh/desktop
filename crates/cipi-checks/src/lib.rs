//! What the Toolbox of the app looks at outside the app itself: a page as a
//! browser receives it, its certificate, what public DNS and the registries say
//! of a domain, the ports of a computer, and the files of a project.
//!
//! It brings back facts. What they mean (a missing header, a policy that lets
//! anybody send mail) is decided by the interface, in
//! `apps/desktop/src/areas/toolbox/lib`, where it can be read and tested apart.

mod advisories;
mod certificate;
mod domain;
mod error;
mod page;
mod passwords;
mod ports;
mod project;

pub use advisories::{audit, installed, Advisory, Audit, Installed};
pub use certificate::{certificate_at, Certificate};
pub use domain::{lifecycle, records, registration, Record, Resolver, KINDS};
pub use error::{explain, CheckError};
pub use page::{ask, client, Ask, Exchange, Field, Hop, Local, Timing, MAX_BODY};
pub use passwords::{hash, verify, Algorithm};
pub use ports::{knock, listening, Holder, Knock};
pub use project::{compare_env, look_at, EnvComparison, Project, Version};

#[cfg(test)]
mod testing;
