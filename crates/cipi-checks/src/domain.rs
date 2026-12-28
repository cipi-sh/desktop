use cipi_core::network::ResolvedProxy;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::CheckError;
use crate::page::{ask, Ask, Exchange};

/// The records one looks for, in the order they are shown.
pub const KINDS: [&str; 8] = ["A", "AAAA", "CNAME", "MX", "NS", "TXT", "CAA", "SOA"];

/// Who is asked. Both answer over HTTPS, so the question goes through the proxy
/// of the settings, and what comes back is what the world sees rather than what
/// this computer or its network was told.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Resolver {
    /// 1.1.1.1
    Cloudflare,
    /// 8.8.8.8
    Google,
}

impl Resolver {
    const fn address(self) -> &'static str {
        match self {
            Self::Cloudflare => "https://cloudflare-dns.com/dns-query",
            Self::Google => "https://dns.google/resolve",
        }
    }
}

/// One record. A long `TXT` comes in one piece, without quotes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Record {
    /// The name that has it: with a `CNAME`, not the one that was asked.
    pub name: String,
    /// One of [`KINDS`].
    pub kind: String,
    /// For how many seconds others may keep it.
    pub ttl: u64,
    /// What it says.
    pub value: String,
}

#[derive(Deserialize)]
struct Reply {
    #[serde(rename = "Status")]
    status: u16,
    #[serde(rename = "Answer", default)]
    answer: Vec<Answer>,
}

#[derive(Deserialize)]
struct Answer {
    name: String,
    #[serde(rename = "type")]
    kind: u16,
    #[serde(rename = "TTL", default)]
    ttl: u64,
    data: String,
}

fn number(kind: &str) -> Option<u16> {
    Some(match kind {
        "A" => 1,
        "NS" => 2,
        "CNAME" => 5,
        "SOA" => 6,
        "MX" => 15,
        "TXT" => 16,
        "AAAA" => 28,
        "CAA" => 257,
        _ => return None,
    })
}

/// A name as DNS has it. `_dmarc.example.com` is one, `https://example.com` is
/// not. One with accents has to be written as `xn--…`, since the table of all
/// letters is not in the app.
fn name(typed: &str) -> Result<String, CheckError> {
    let trimmed = typed.trim().trim_end_matches('.');
    let ascii = url::Host::parse(&trimmed.replace('_', "0"))
        .ok()
        .map(|host| matches!(host, url::Host::Domain(_)));
    if ascii == Some(true) && trimmed.contains('.') && trimmed.len() <= 253 {
        return Ok(trimmed.to_ascii_lowercase());
    }
    if !trimmed.is_ascii() {
        return Err(CheckError::Invalid(
            "Write the name as DNS has it, with xn--.".to_owned(),
        ));
    }
    Err(CheckError::Invalid(format!(
        "\"{trimmed}\" is not the name of a domain."
    )))
}

async fn get(url: String, proxy: &ResolvedProxy, accept: &str) -> Result<Exchange, CheckError> {
    let request = Ask {
        url,
        headers: vec![("accept".to_owned(), accept.to_owned())],
        follow: true,
        ..Ask::default()
    };
    ask(&request, proxy, None).await
}

/// The records of one kind a name has. None is an answer too.
pub async fn records(
    resolver: Resolver,
    domain: &str,
    kind: &str,
    proxy: &ResolvedProxy,
) -> Result<Vec<Record>, CheckError> {
    records_from(resolver.address(), domain, kind, proxy).await
}

async fn records_from(
    base: &str,
    domain: &str,
    kind: &str,
    proxy: &ResolvedProxy,
) -> Result<Vec<Record>, CheckError> {
    let domain = name(domain)?;
    let wanted = number(kind)
        .ok_or_else(|| CheckError::Invalid(format!("{kind} is not a kind of record.")))?;
    let found = get(
        format!("{base}?name={domain}&type={kind}"),
        proxy,
        "application/dns-json",
    )
    .await?;
    let reply: Reply = serde_json::from_str(&found.body)
        .map_err(|_| CheckError::Unreachable("The DNS service gave no answer.".to_owned()))?;
    match reply.status {
        // 3 is a name that does not exist: it has no records.
        0 | 3 => Ok(reply
            .answer
            .into_iter()
            .filter(|a| a.kind == wanted)
            .map(|a| Record {
                name: a.name.trim_end_matches('.').to_owned(),
                kind: kind.to_owned(),
                ttl: a.ttl,
                value: if kind == "TXT" {
                    unquote(&a.data)
                } else {
                    a.data
                },
            })
            .collect()),
        2 => Err(CheckError::Unreachable(format!(
            "The DNS servers of {domain} do not answer as they should."
        ))),
        status => Err(CheckError::Unreachable(format!(
            "The DNS service refused the question ({status})."
        ))),
    }
}

/// `"v=spf1 " "-all"` is one text cut in two.
fn unquote(data: &str) -> String {
    if !data.starts_with('"') {
        return data.to_owned();
    }
    let mut out = String::new();
    let mut inside = false;
    let mut escaped = false;
    for c in data.chars() {
        match c {
            _ if escaped => {
                out.push(c);
                escaped = false;
            }
            '\\' if inside => escaped = true,
            '"' => inside = !inside,
            _ if inside => out.push(c),
            _ => {}
        }
    }
    out
}

/// What the registry says of a domain (RDAP, which took the place of WHOIS), or
/// nothing when it does not answer to it.
pub async fn registration(
    domain: &str,
    proxy: &ResolvedProxy,
) -> Result<Option<Value>, CheckError> {
    registration_from("https://rdap.org/domain", domain, proxy).await
}

async fn registration_from(
    base: &str,
    domain: &str,
    proxy: &ResolvedProxy,
) -> Result<Option<Value>, CheckError> {
    let domain = name(domain)?;
    let found = get(format!("{base}/{domain}"), proxy, "application/rdap+json").await?;
    Ok((found.status == 200)
        .then(|| serde_json::from_str(&found.body).ok())
        .flatten())
}

/// The releases of a product and until when each one is supported, from
/// endoflife.date. Nothing when it does not know the product.
pub async fn lifecycle(product: &str, proxy: &ResolvedProxy) -> Result<Option<Value>, CheckError> {
    lifecycle_from("https://endoflife.date/api", product, proxy).await
}

async fn lifecycle_from(
    base: &str,
    product: &str,
    proxy: &ResolvedProxy,
) -> Result<Option<Value>, CheckError> {
    if product.is_empty()
        || !product
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err(CheckError::Invalid(format!(
            "\"{product}\" is not the name of a product."
        )));
    }
    let found = get(format!("{base}/{product}.json"), proxy, "application/json").await?;
    match found.status {
        200 => Ok(serde_json::from_str(&found.body).ok()),
        404 => Ok(None),
        status => Err(CheckError::Unreachable(format!(
            "endoflife.date answered {status}."
        ))),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use crate::testing::PlainServer;

    fn json(status: u16, body: &str) -> Vec<u8> {
        format!(
            "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
        .into()
    }

    #[test]
    fn names_are_checked_before_they_are_asked() {
        assert_eq!(name(" Example.COM. ").unwrap(), "example.com");
        assert_eq!(name("_dmarc.example.com").unwrap(), "_dmarc.example.com");
        assert_eq!(name("xn--caff-8oa.it").unwrap(), "xn--caff-8oa.it");
        for wrong in [
            "",
            "caffè.it",
            "localhost",
            "127.0.0.1",
            "https://example.com",
            "a b.com",
            "x.com?y=1",
        ] {
            assert!(name(wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn a_long_text_is_put_back_together() {
        assert_eq!(
            unquote(r#""v=spf1 include:a" " -all""#),
            "v=spf1 include:a -all"
        );
        assert_eq!(unquote(r#""say \"hi\"""#), r#"say "hi""#);
        assert_eq!(unquote("bare"), "bare");
    }

    #[tokio::test]
    async fn keeps_only_the_kind_that_was_asked() {
        let server = PlainServer::start(|_| {
            json(200, r#"{"Status":0,"Answer":[{"name":"www.example.com.","type":5,"TTL":300,"data":"example.com."},{"name":"example.com.","type":1,"TTL":60,"data":"203.0.113.7"}]}"#)
        })
        .await;
        let off = ResolvedProxy::off();
        let found = records_from(&server.address, "www.example.com", "A", &off)
            .await
            .unwrap();
        assert_eq!(
            found,
            [Record {
                name: "example.com".to_owned(),
                kind: "A".to_owned(),
                ttl: 60,
                value: "203.0.113.7".to_owned()
            }]
        );
        assert!(server.seen()[0].starts_with("GET /?name=www.example.com&type=A "));
        assert!(records_from(&server.address, "example.com", "PTR", &off)
            .await
            .is_err());
    }

    #[tokio::test]
    async fn a_name_that_does_not_exist_has_no_records() {
        let off = ResolvedProxy::off();
        let none = PlainServer::start(|_| json(200, r#"{"Status":3}"#)).await;
        assert!(records_from(&none.address, "nope.example.com", "A", &off)
            .await
            .unwrap()
            .is_empty());
        let broken = PlainServer::start(|_| json(200, r#"{"Status":2}"#)).await;
        assert!(records_from(&broken.address, "example.com", "A", &off)
            .await
            .is_err());
    }

    #[tokio::test]
    async fn registries_and_products_may_not_be_known() {
        let off = ResolvedProxy::off();
        let server = PlainServer::start(|request| {
            if request.contains("known") && !request.contains("unknown") {
                json(200, r#"{"handle":"X"}"#)
            } else {
                json(404, "{}")
            }
        })
        .await;
        let at = &server.address;
        let handle = registration_from(at, "known.com", &off).await.unwrap();
        assert_eq!(handle.unwrap()["handle"], "X");
        assert!(registration_from(at, "unknown.com", &off)
            .await
            .unwrap()
            .is_none());
        assert!(lifecycle_from(at, "known", &off).await.unwrap().is_some());
        assert!(lifecycle_from(at, "unknown", &off).await.unwrap().is_none());
        assert!(lifecycle_from(at, "../secret", &off).await.is_err());
    }
}
