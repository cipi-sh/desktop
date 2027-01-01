//! What a site answers to somebody who asks for what they should not.

use std::sync::LazyLock;

use cipi_checks::{ask, certificate_at, Ask, CheckError, Exchange, Local};
use cipi_core::network::ResolvedProxy;
use regex::Regex;

use crate::finding::{Finding, Severity, Source, Stage};
use crate::packages::date;
use crate::Kind;

const AT_ONCE: usize = 5;
const PATIENCE: u64 = 12;
/// A certificate is renewed a month before, so at this point it was not.
const RENEW: u64 = 14 * 86_400;

/// An address of a site.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outside {
    /// With `https://`, without a path.
    pub url: String,
    /// The public one. What is only there while working is not a problem here.
    pub public: bool,
}

/// Something to ask for, and what an answer has in it when it is the real one.
/// A site that answers every address with its home page has none of these.
struct Probe {
    path: &'static str,
    rule: &'static str,
    severity: Severity,
    title: &'static str,
    proof: &'static str,
    on: Option<Kind>,
    /// Normal while working on the site.
    working: bool,
}

const fn probe(
    path: &'static str,
    severity: Severity,
    title: &'static str,
    proof: &'static str,
) -> Probe {
    Probe {
        path,
        rule: "open/file",
        severity,
        title,
        proof,
        on: None,
        working: false,
    }
}

const ENV: &str = r"(?m)^(?:export )?[A-Z][A-Z0-9_]+=";
const DUMP: &str =
    r"(?i)-- (?:MySQL|MariaDB|PostgreSQL)[^\n]*dump|CREATE TABLE|INSERT INTO|DROP TABLE";

const PROBES: [Probe; 21] = [
    probe(
        "/.env",
        Severity::Critical,
        "Anybody can read the settings",
        ENV,
    ),
    probe(
        "/.env.bak",
        Severity::Critical,
        "Anybody can read the settings",
        ENV,
    ),
    probe(
        "/.env.production",
        Severity::Critical,
        "Anybody can read the settings",
        ENV,
    ),
    probe(
        "/.git/HEAD",
        Severity::Critical,
        "Anybody can download the code",
        r"^ref: refs/",
    ),
    probe(
        "/wp-config.php.bak",
        Severity::Critical,
        "Anybody can read the settings",
        "DB_PASSWORD",
    ),
    probe(
        "/wp-config.php~",
        Severity::Critical,
        "Anybody can read the settings",
        "DB_PASSWORD",
    ),
    probe(
        "/wp-config.php.save",
        Severity::Critical,
        "Anybody can read the settings",
        "DB_PASSWORD",
    ),
    probe(
        "/dump.sql",
        Severity::Critical,
        "Anybody can download the database",
        DUMP,
    ),
    probe(
        "/backup.sql",
        Severity::Critical,
        "Anybody can download the database",
        DUMP,
    ),
    probe(
        "/database.sql",
        Severity::Critical,
        "Anybody can download the database",
        DUMP,
    ),
    probe(
        "/storage/logs/laravel.log",
        Severity::High,
        "Anybody can read the log",
        r"\[\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d",
    ),
    probe(
        "/wp-content/debug.log",
        Severity::High,
        "Anybody can read the log",
        r"PHP (?:Notice|Warning|Fatal|Deprecated|Parse)",
    ),
    probe(
        "/.vscode/sftp.json",
        Severity::Critical,
        "Anybody can read how to reach the server",
        r#""(?:password|host|privateKeyPath)""#,
    ),
    probe(
        "/phpinfo.php",
        Severity::High,
        "A page tells everything about PHP",
        r"<title>[^<]*phpinfo\(\)|PHP Version",
    ),
    probe(
        "/info.php",
        Severity::High,
        "A page tells everything about PHP",
        r"<title>[^<]*phpinfo\(\)|PHP Version",
    ),
    probe(
        "/adminer.php",
        Severity::High,
        "Anybody can try to get into the database",
        r"(?i)adminer",
    ),
    probe(
        "/composer.lock",
        Severity::Low,
        "Anybody can read which versions it is made with",
        r#""packages"\s*:"#,
    ),
    Probe {
        rule: "open/telescope",
        working: true,
        on: Some(Kind::Laravel),
        ..probe(
            "/telescope",
            Severity::High,
            "Telescope is open to everybody",
            r"<title>[^<]*Telescope|window\.Telescope",
        )
    },
    Probe {
        rule: "open/horizon",
        working: true,
        on: Some(Kind::Laravel),
        ..probe(
            "/horizon",
            Severity::High,
            "Horizon is open to everybody",
            r"<title>[^<]*Horizon|window\.Horizon",
        )
    },
    Probe {
        rule: "open/ignition",
        working: true,
        on: Some(Kind::Laravel),
        ..probe(
            "/_ignition/health-check",
            Severity::Critical,
            "The error page can run commands",
            "can_execute_commands",
        )
    },
    Probe {
        rule: "open/users",
        working: true,
        on: Some(Kind::WordPress),
        ..probe(
            "/wp-json/wp/v2/users",
            Severity::Low,
            "Anybody can read the names to log in with",
            r#""slug"\s*:\s*""#,
        )
    },
];

static PROOFS: LazyLock<Vec<(&'static Probe, Regex)>> = LazyLock::new(|| {
    PROBES
        .iter()
        .filter_map(|probe| Some((probe, Regex::new(probe.proof).ok()?)))
        .collect()
});

fn host(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    rest.split(['/', ':']).next().unwrap_or(rest)
}

/// What the headers of the home page leave out.
fn of_headers(at: &Outside, home: &Exchange) -> Vec<Finding> {
    let value = |name: &str| {
        home.headers
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    };
    let key = host(&at.url);
    let mut found = Vec::new();
    let mut missing = Vec::new();
    let mut lacks = |there: bool, name: &str, why: &str| {
        if !there {
            missing.push(format!("{name}: {why}"));
        }
    };
    lacks(
        value("strict-transport-security").is_some(),
        "Strict-Transport-Security",
        "a browser may start from plain HTTP",
    );
    lacks(
        value("x-content-type-options").is_some(),
        "X-Content-Type-Options",
        "an uploaded file may be taken for a program",
    );
    lacks(
        value("x-frame-options").is_some()
            || value("content-security-policy").is_some_and(|c| c.contains("frame-ancestors")),
        "X-Frame-Options",
        "another site may show this one inside a page of its own",
    );
    lacks(
        value("content-security-policy").is_some(),
        "Content-Security-Policy",
        "a script that gets in can do anything",
    );
    lacks(
        value("referrer-policy").is_some(),
        "Referrer-Policy",
        "other sites may read the addresses people come from",
    );
    if !missing.is_empty() {
        found.push(
            Finding::new(
                "headers",
                key,
                Stage::Exposure,
                Severity::Low,
                "Headers that protect who visits are missing",
            )
            .with(missing),
        );
    }
    let bare: Vec<String> = home
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("set-cookie"))
        .filter_map(|(_, cookie)| {
            let name = cookie.split('=').next()?.trim().to_owned();
            let rest = cookie.to_lowercase();
            let session = ["sess", "auth", "token", "login"]
                .iter()
                .any(|w| name.to_lowercase().contains(w))
                && !name.eq_ignore_ascii_case("xsrf-token");
            let mut lacks = Vec::new();
            if !rest.contains("secure") {
                lacks.push("Secure");
            }
            if session && !rest.contains("httponly") {
                lacks.push("HttpOnly");
            }
            (!lacks.is_empty()).then(|| format!("{name}: without {}", lacks.join(" and ")))
        })
        .collect();
    if !bare.is_empty() {
        found.push(
            Finding::new(
                "cookies",
                key,
                Stage::Exposure,
                Severity::Medium,
                "Cookies that can be read on the way",
            )
            .with(bare),
        );
    }
    if let Some(shown) = value("x-powered-by").filter(|v| v.contains('/')) {
        found.push(
            Finding::new(
                "powered",
                key,
                Stage::Exposure,
                Severity::Low,
                "It tells everybody its version of PHP",
            )
            .saying(format!("X-Powered-By: {shown}")),
        );
    }
    found
}

/// Asks the site at `at` for what it should not give. Only reads, and only
/// what anybody can ask for.
pub async fn look(
    at: &Outside,
    kind: Kind,
    now: u64,
    proxy: &ResolvedProxy,
    local: &Local,
) -> Result<Vec<Finding>, CheckError> {
    let base = at.url.trim_end_matches('/');
    let mut found = Vec::new();
    let mut expired = false;
    if at.public && base.starts_with("https://") {
        let name = host(base);
        if let Ok(certificate) = certificate_at(name, 443, proxy, Some(local)).await {
            let ends = u64::try_from(certificate.until).unwrap_or_default();
            expired = ends < now;
            found.extend(of_certificate(name, ends, now));
        }
    }
    let home = ask(
        &Ask {
            url: format!("{base}/"),
            follow: true,
            timeout: Some(PATIENCE),
            // Said above: the rest of the site is still there to be looked at.
            insecure: expired,
            ..Ask::default()
        },
        proxy,
        Some(local),
    )
    .await?;
    if at.public {
        found.extend(of_headers(at, &home));
        found.extend(of_plain(at, &home, proxy, local).await);
    }
    let wanted: Vec<_> = PROOFS
        .iter()
        .filter(|(probe, _)| probe.on.is_none_or(|on| on == kind))
        .collect();
    for some in wanted.chunks(AT_ONCE) {
        let mut asked = tokio::task::JoinSet::new();
        for (probe, proof) in some {
            let (proxy, local) = (proxy.clone(), local.clone());
            let ask_for = Ask {
                url: format!("{base}{}", probe.path),
                // The first lines are enough to know what it is.
                headers: vec![("range".to_owned(), "bytes=0-16383".to_owned())],
                timeout: Some(PATIENCE),
                insecure: expired,
                ..Ask::default()
            };
            asked.spawn(async move {
                let reply = ask(&ask_for, &proxy, Some(&local)).await.ok()?;
                (matches!(reply.status, 200 | 206) && proof.is_match(&reply.body)).then_some(*probe)
            });
        }
        while let Some(done) = asked.join_next().await {
            let Ok(Some(probe)) = done else { continue };
            let mut finding = Finding::new(
                probe.rule,
                &format!("{}\0{}", host(base), probe.path),
                Stage::Exposure,
                probe.severity,
                probe.title,
            );
            finding.source = Source::Cipi;
            finding.link = Some(format!("{base}{}", probe.path));
            finding.online = probe.working && !at.public;
            found.push(finding);
        }
    }
    Ok(found)
}

fn of_certificate(name: &str, ends: u64, now: u64) -> Option<Finding> {
    let (severity, title) = if ends < now {
        (Severity::Critical, "The certificate has expired")
    } else if ends < now + RENEW {
        (Severity::High, "The certificate is about to expire")
    } else {
        return None;
    };
    Some(
        Finding::new("certificate", name, Stage::Exposure, severity, title)
            .saying(format!("{name}, until {}", date(ends))),
    )
}

/// Whether plain HTTP leads to HTTPS.
async fn of_plain(
    at: &Outside,
    home: &Exchange,
    proxy: &ResolvedProxy,
    local: &Local,
) -> Option<Finding> {
    if !home.url.starts_with("https://") {
        return None;
    }
    let name = host(&at.url);
    let plain = Ask {
        url: format!("http://{name}/"),
        timeout: Some(PATIENCE),
        ..Ask::default()
    };
    let reply = ask(&plain, proxy, Some(local)).await.ok()?;
    let sent_on = reply.hops.iter().any(|hop| hop.to.starts_with("https://"));
    (reply.status < 400 && !sent_on).then(|| {
        Finding::new(
            "plain",
            name,
            Stage::Exposure,
            Severity::Medium,
            "It can also be used over plain HTTP",
        )
        .saying(format!("http://{name} does not lead to https://{name}"))
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A site that answers by path, and with its home page to anything else.
    async fn site(files: &'static [(&'static str, &'static str)]) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                tokio::spawn(async move {
                    let mut room = [0_u8; 4096];
                    let read = socket.read(&mut room).await.unwrap_or(0);
                    let asked = String::from_utf8_lossy(room.get(..read).unwrap()).into_owned();
                    let path = asked.split(' ').nth(1).unwrap_or("/").to_owned();
                    let body = files
                        .iter()
                        .find(|(p, _)| *p == path)
                        .map_or("<!doctype html><title>Home</title>", |(_, b)| b);
                    let reply = format!(
                        "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = socket.write_all(reply.as_bytes()).await;
                });
            }
        });
        at
    }

    async fn paths(url: String, kind: Kind) -> Vec<(String, bool)> {
        let at = Outside { url, public: false };
        let mut found: Vec<_> = look(&at, kind, 0, &ResolvedProxy::off(), &Local::default())
            .await
            .unwrap()
            .into_iter()
            .map(|f| {
                let link = f.link.unwrap();
                (link.trim_start_matches(&at.url).to_owned(), f.online)
            })
            .collect();
        found.sort();
        found
    }

    #[tokio::test]
    async fn tells_what_is_open_from_a_home_page() {
        assert_eq!(PROOFS.len(), PROBES.len());
        let shut = site(&[]).await;
        assert!(paths(shut, Kind::Laravel).await.is_empty());
        let open = site(&[
            ("/.env", "APP_KEY=base64:x\n"),
            ("/.git/HEAD", "ref: refs/heads/main\n"),
            ("/telescope", "<title>Telescope</title>"),
        ])
        .await;
        assert_eq!(
            paths(open, Kind::Laravel).await,
            [
                ("/.env".to_owned(), false),
                ("/.git/HEAD".to_owned(), false),
                ("/telescope".to_owned(), true)
            ]
        );
    }

    #[test]
    fn what_the_headers_leave_out() {
        let mut home = Exchange {
            headers: vec![
                (
                    "Set-Cookie".to_owned(),
                    "shop_session=x; path=/; HttpOnly".to_owned(),
                ),
                ("Set-Cookie".to_owned(), "theme=dark; Secure".to_owned()),
                ("X-Powered-By".to_owned(), "PHP/8.3.1".to_owned()),
            ],
            ..Exchange::default()
        };
        let at = Outside {
            url: "https://shop.example.com".to_owned(),
            public: true,
        };
        let found = of_headers(&at, &home);
        let rules: Vec<_> = found
            .iter()
            .map(|f| (f.rule.as_str(), f.more.len()))
            .collect();
        assert_eq!(rules, [("headers", 5), ("cookies", 1), ("powered", 0)]);
        home.headers = [
            ("strict-transport-security", "max-age=1"),
            ("x-content-type-options", "nosniff"),
            ("content-security-policy", "frame-ancestors 'self'"),
            ("referrer-policy", "same-origin"),
        ]
        .map(|(n, v)| (n.to_owned(), v.to_owned()))
        .to_vec();
        assert!(of_headers(&at, &home).is_empty());
    }

    #[test]
    fn a_certificate_nobody_renewed() {
        let day = 86_400;
        assert_eq!(of_certificate("a.com", 30 * day, day), None);
        let soon = of_certificate("a.com", 10 * day, day);
        assert_eq!(soon.map(|f| f.severity), Some(Severity::High));
        let past = of_certificate("a.com", day, 2 * day);
        assert_eq!(past.map(|f| f.severity), Some(Severity::Critical));
    }
}
