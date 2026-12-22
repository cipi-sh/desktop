//! Getting a TCP connection to a host, and saying well why there is none.

use std::io;
use std::net::SocketAddr;
use std::time::Duration;

use tokio::net::{lookup_host, TcpStream};
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};

use crate::error::{io_reason, SshError};

/// How long one address gets before the next is tried beside it, so a dead
/// IPv6 route does not hold up a working IPv4 one.
const NEXT_ADDRESS: Duration = Duration::from_millis(300);

pub(crate) async fn reach(host: &str, port: u16, limit: Duration) -> Result<TcpStream, SshError> {
    let timed_out = || SshError::TimedOut {
        host: host.to_owned(),
        port,
        seconds: limit.as_secs(),
    };
    let found = timeout(limit, async {
        let addresses: Vec<SocketAddr> = lookup_host((bare(host), port))
            .await
            .map_err(|_| not_found(host))?
            .collect();
        if addresses.is_empty() {
            return Err(not_found(host));
        }
        race(addresses)
            .await
            .map_err(|e| explain(host, port, limit, &e))
    })
    .await
    .map_err(|_| timed_out())??;
    let _ = found.set_nodelay(true);
    Ok(found)
}

/// `[::1]` as `::1`: people paste addresses with their brackets.
fn bare(host: &str) -> &str {
    host.strip_prefix('[')
        .and_then(|h| h.strip_suffix(']'))
        .unwrap_or(host)
}

fn not_found(host: &str) -> SshError {
    SshError::HostNotFound {
        host: host.to_owned(),
    }
}

fn explain(host: &str, port: u16, limit: Duration, error: &io::Error) -> SshError {
    let host = host.to_owned();
    match error.kind() {
        io::ErrorKind::ConnectionRefused => SshError::Refused { host, port },
        io::ErrorKind::TimedOut => SshError::TimedOut {
            host,
            port,
            seconds: limit.as_secs(),
        },
        _ => SshError::Unreachable {
            host,
            reason: io_reason(error),
        },
    }
}

/// The first address that answers; when none does, the first one's error,
/// which is the one the system prefers.
async fn race(addresses: Vec<SocketAddr>) -> io::Result<TcpStream> {
    let mut attempts = JoinSet::new();
    let mut failure: Option<(usize, io::Error)> = None;
    let mut waiting = addresses.into_iter().enumerate();
    let mut next = waiting.next();
    loop {
        if let Some((i, address)) = next.take() {
            attempts.spawn(async move { (i, TcpStream::connect(address).await) });
        }
        let more = waiting.len() > 0;
        tokio::select! {
            done = attempts.join_next() => match done {
                Some(Ok((_, Ok(stream)))) => return Ok(stream),
                Some(Ok((i, Err(e)))) => {
                    if failure.as_ref().is_none_or(|(first, _)| i < *first) {
                        failure = Some((i, e));
                    }
                    next = waiting.next();
                }
                Some(Err(_)) => next = waiting.next(),
                None => {
                    return Err(failure.map_or_else(
                        || io::Error::from(io::ErrorKind::HostUnreachable),
                        |(_, e)| e,
                    ));
                }
            },
            () = sleep(NEXT_ADDRESS), if more => next = waiting.next(),
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    const LIMIT: Duration = Duration::from_secs(5);

    #[tokio::test]
    async fn the_address_that_answers_wins() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let good = listener.local_addr().unwrap();
        let closed = {
            let gone = TcpListener::bind("127.0.0.1:0").await.unwrap();
            gone.local_addr().unwrap()
        };
        let stream = race(vec![closed, good]).await.unwrap();
        assert_eq!(stream.peer_addr().unwrap(), good);
    }

    #[tokio::test]
    async fn a_closed_port_is_refused() {
        let port = {
            let gone = TcpListener::bind("127.0.0.1:0").await.unwrap();
            gone.local_addr().unwrap().port()
        };
        let error = reach("[127.0.0.1]", port, LIMIT).await.unwrap_err();
        assert_eq!(error.code(), "refused");
    }

    #[tokio::test]
    async fn a_name_that_does_not_exist_says_so() {
        let error = reach("no-such-host.invalid", 22, LIMIT).await.unwrap_err();
        assert!(matches!(
            error,
            SshError::HostNotFound { .. } | SshError::TimedOut { .. }
        ));
    }
}
