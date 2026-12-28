use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::net::TcpStream;

use crate::error::CheckError;

const TIMEOUT: Duration = Duration::from_secs(5);

/// How a port answered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Knock {
    /// Something listens there, and how long it took.
    Open {
        /// Milliseconds.
        millis: u64,
    },
    /// The computer answers, and nothing listens there.
    Closed,
    /// Nobody answers: a firewall drops the packets, or the computer is off.
    Silent,
}

/// Tries to connect, and hangs up at once.
pub async fn knock(host: &str, port: u16) -> Result<Knock, CheckError> {
    let host = host.trim();
    if host.is_empty() || host.contains(['/', ' ', '@']) || port == 0 {
        return Err(CheckError::Invalid(
            "Type the name or the address of a computer, and a port.".to_owned(),
        ));
    }
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let mut addresses = tokio::net::lookup_host((bare, port))
        .await
        .map_err(|_| CheckError::Unreachable(format!("There is no address for {host}.")))?;
    let mut last = Knock::Silent;
    let first = addresses.next();
    // A name may have an IPv6 address this network cannot reach.
    for address in first.into_iter().chain(addresses.take(3)) {
        let started = Instant::now();
        last = match tokio::time::timeout(TIMEOUT, TcpStream::connect(address)).await {
            Ok(Ok(_)) => {
                return Ok(Knock::Open {
                    millis: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                })
            }
            Ok(Err(e)) if e.kind() == std::io::ErrorKind::ConnectionRefused => Knock::Closed,
            _ => Knock::Silent,
        };
    }
    Ok(last)
}

/// A program that listens on this computer.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Holder {
    /// The port.
    pub port: u16,
    /// Not known when the program belongs to somebody else.
    pub pid: Option<u32>,
    /// Its name, when the program is known.
    pub program: Option<String>,
    /// Where it listens: `127.0.0.1`, `*`…
    pub addresses: Vec<String>,
}

/// The programs that listen on this computer, by port. May block: it reads
/// `/proc`, or runs `lsof` on a Mac.
pub fn listening() -> Result<Vec<Holder>, CheckError> {
    found_by_the_system().map(gather)
}

type Row = (u16, Option<u32>, Option<String>, String);

/// One line for each program and port, however many addresses it listens on.
fn gather(rows: Vec<Row>) -> Vec<Holder> {
    let mut all: BTreeMap<(u16, Option<u32>), Holder> = BTreeMap::new();
    for (port, pid, program, address) in rows {
        let holder = all.entry((port, pid)).or_insert_with(|| Holder {
            port,
            pid,
            program,
            addresses: Vec::new(),
        });
        if !holder.addresses.contains(&address) {
            holder.addresses.push(address);
        }
    }
    all.into_values().collect()
}

#[cfg(not(target_os = "linux"))]
fn found_by_the_system() -> Result<Vec<Row>, CheckError> {
    let out = std::process::Command::new("/usr/sbin/lsof")
        .args(["-nP", "-iTCP", "-sTCP:LISTEN", "-FpcLn"])
        .output()
        .map_err(|e| CheckError::Local(format!("lsof did not run: {e}")))?;
    Ok(read_lsof(&String::from_utf8_lossy(&out.stdout)))
}

/// `lsof -F`: a letter and a value on each line. `p` starts a program, `n` is
/// one of its sockets.
#[cfg_attr(target_os = "linux", allow(dead_code))]
fn read_lsof(text: &str) -> Vec<Row> {
    let mut pid = None;
    let mut program = None;
    let mut rows = Vec::new();
    for line in text.lines() {
        let mut letters = line.chars();
        let kind = letters.next();
        let value = letters.as_str();
        match kind {
            Some('p') => {
                pid = value.parse().ok();
                program = None;
            }
            Some('c') => program = Some(value.replace("\\x20", " ")),
            Some('n') => {
                if let Some((address, port)) = value.rsplit_once(':') {
                    if let Ok(port) = port.parse() {
                        let address = address.trim_start_matches('[').trim_end_matches(']');
                        rows.push((port, pid, program.clone(), address.to_owned()));
                    }
                }
            }
            _ => {}
        }
    }
    rows
}

#[cfg(target_os = "linux")]
fn found_by_the_system() -> Result<Vec<Row>, CheckError> {
    let mut sockets = std::fs::read_to_string("/proc/net/tcp")
        .map(|text| read_proc(&text))
        .map_err(|e| CheckError::Local(format!("/proc/net/tcp cannot be read: {e}")))?;
    // Without IPv6 there is no second list.
    if let Ok(text) = std::fs::read_to_string("/proc/net/tcp6") {
        sockets.extend(read_proc(&text));
    }
    let owners = owners();
    Ok(sockets
        .into_iter()
        .map(|(port, address, inode)| {
            let owner = owners.get(&inode);
            (
                port,
                owner.map(|(pid, _)| *pid),
                owner.map(|(_, name)| name.clone()),
                address,
            )
        })
        .collect())
}

/// `/proc/net/tcp`: the sockets in the state `0A`, which listen.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn read_proc(text: &str) -> Vec<(u16, String, u64)> {
    text.lines()
        .skip(1)
        .filter_map(|line| {
            let fields: Vec<&str> = line.split_whitespace().collect();
            if *fields.get(3)? != "0A" {
                return None;
            }
            let (address, port) = fields.get(1)?.split_once(':')?;
            Some((
                u16::from_str_radix(port, 16).ok()?,
                readable(address)?,
                fields.get(9)?.parse().ok()?,
            ))
        })
        .collect()
}

/// An address of `/proc/net/tcp`: groups of 32 bits, each in the order of the
/// processor.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn readable(raw: &str) -> Option<String> {
    let bytes: Vec<u8> = hex::decode(raw)
        .ok()?
        .chunks(4)
        .flat_map(|word| word.iter().rev().copied().collect::<Vec<_>>())
        .collect();
    if bytes.iter().all(|b| *b == 0) {
        return Some("*".to_owned());
    }
    match <[u8; 4]>::try_from(bytes.as_slice()) {
        Ok(four) => Some(std::net::Ipv4Addr::from(four).to_string()),
        Err(_) => <[u8; 16]>::try_from(bytes.as_slice()).ok().map(|sixteen| {
            let v6 = std::net::Ipv6Addr::from(sixteen);
            v6.to_ipv4_mapped()
                .map_or_else(|| v6.to_string(), |v4| v4.to_string())
        }),
    }
}

/// Which program has each socket open, for the programs this user may look at.
#[cfg(target_os = "linux")]
fn owners() -> BTreeMap<u64, (u32, String)> {
    let mut out = BTreeMap::new();
    let Ok(programs) = std::fs::read_dir("/proc") else {
        return out;
    };
    for program in programs.flatten() {
        let Some(pid) = program.file_name().to_str().and_then(|n| n.parse().ok()) else {
            continue;
        };
        let Ok(open) = std::fs::read_dir(program.path().join("fd")) else {
            continue;
        };
        let name = std::fs::read_to_string(program.path().join("comm")).unwrap_or_default();
        for descriptor in open.flatten() {
            let target = std::fs::read_link(descriptor.path()).unwrap_or_default();
            let inode = target
                .to_str()
                .and_then(|t| t.strip_prefix("socket:["))
                .and_then(|t| t.strip_suffix(']'))
                .and_then(|t| t.parse().ok());
            if let Some(inode) = inode {
                out.insert(inode, (pid, name.trim().to_owned()));
            }
        }
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn reads_lsof() {
        let text = "p412\ncnginx\nLroot\nf6\nn*:80\nf7\nn[::1]:80\np900\ncAdobe\\x20App\nLme\nf3\nn127.0.0.1:45623\nnnot-a-port\n";
        let all = gather(read_lsof(text));
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].port, 80);
        assert_eq!(all[0].pid, Some(412));
        assert_eq!(all[0].addresses, ["*", "::1"]);
        assert_eq!(all[1].program.as_deref(), Some("Adobe App"));
    }

    #[test]
    fn reads_proc() {
        let text = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n\
   0: 0100007F:0CEA 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 4242 1\n\
   1: 0100007F:0CEB 0100007F:1111 01 00000000:00000000 00:00000000 00000000  1000        0 4243 1\n\
   2: 00000000:0050 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 77 1\n";
        assert_eq!(
            read_proc(text),
            [
                (3306, "127.0.0.1".to_owned(), 4242),
                (80, "*".to_owned(), 77)
            ]
        );
        assert_eq!(
            readable("00000000000000000000000001000000").as_deref(),
            Some("::1")
        );
        assert_eq!(
            readable("0000000000000000FFFF00000100007F").as_deref(),
            Some("127.0.0.1")
        );
        assert_eq!(readable("zz"), None);
    }

    #[tokio::test]
    async fn knocks_and_finds_itself() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(matches!(
            knock("127.0.0.1", port).await.unwrap(),
            Knock::Open { .. }
        ));
        let me = listening()
            .unwrap()
            .into_iter()
            .find(|h| h.port == port)
            .unwrap();
        assert_eq!(me.pid, Some(std::process::id()));
        drop(listener);
        assert_eq!(knock("127.0.0.1", port).await.unwrap(), Knock::Closed);
    }

    #[tokio::test]
    async fn an_address_is_not_a_computer() {
        for wrong in ["", "https://example.com", "me@example.com"] {
            assert_eq!(knock(wrong, 80).await.unwrap_err().code(), "invalid");
        }
        assert_eq!(knock("example.com", 0).await.unwrap_err().code(), "invalid");
    }
}
