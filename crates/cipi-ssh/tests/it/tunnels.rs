use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use cipi_ssh::{open_tunnel, Auth};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{sleep, timeout};

use crate::server::{options, Rules, Server, PASSWORD};

/// Something to reach: it says everything back.
async fn echo() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            tokio::spawn(async move {
                let (mut read, mut write) = stream.split();
                let _ = tokio::io::copy(&mut read, &mut write).await;
            });
        }
    });
    port
}

async fn say(stream: &mut TcpStream, text: &str) -> String {
    stream.write_all(text.as_bytes()).await.unwrap();
    let mut back = vec![0; text.len()];
    timeout(Duration::from_secs(5), stream.read_exact(&mut back))
        .await
        .unwrap()
        .unwrap();
    String::from_utf8(back).unwrap()
}

#[tokio::test]
async fn many_connections_share_a_tunnel() {
    let server = Server::start(Rules::default()).await;
    let port = echo().await;
    let tunnel = open_tunnel(
        &server.target(Auth::Password(PASSWORD.into())),
        Arc::new(server.known()),
        &options(),
        "127.0.0.1",
        port,
    )
    .await
    .unwrap();
    assert!(tunnel.local_addr().ip().is_loopback());
    let mut open = Vec::new();
    for i in 0..8 {
        let mut stream = TcpStream::connect(tunnel.local_addr()).await.unwrap();
        assert_eq!(
            say(&mut stream, &format!("hello {i}")).await,
            format!("hello {i}")
        );
        open.push(stream);
    }
    for stream in &mut open {
        assert_eq!(say(stream, "again").await, "again");
    }
    assert_eq!(server.connections.load(Ordering::SeqCst), 1);

    let mut stream = TcpStream::connect(tunnel.local_addr()).await.unwrap();
    let much = "x".repeat(3_000_000);
    let (mut read, mut write) = stream.split();
    let mut back = Vec::new();
    let ((), read) = tokio::join!(
        async {
            write.write_all(much.as_bytes()).await.unwrap();
            write.shutdown().await.unwrap();
        },
        timeout(Duration::from_secs(20), read.read_to_end(&mut back)),
    );
    read.unwrap().unwrap();
    assert_eq!(back.len(), much.len());
    assert_eq!(tunnel.last_problem(), None);
}

#[tokio::test]
async fn dropping_a_tunnel_closes_it_all() {
    let server = Server::start(Rules::default()).await;
    let port = echo().await;
    let connection = server.connect().await;
    let tunnel = connection.tunnel("127.0.0.1", port).await.unwrap();
    let address = tunnel.local_addr();
    let mut stream = TcpStream::connect(address).await.unwrap();
    say(&mut stream, "hello").await;
    drop(tunnel);
    let mut rest = Vec::new();
    timeout(Duration::from_secs(5), stream.read_to_end(&mut rest))
        .await
        .unwrap()
        .ok();
    assert!(TcpStream::connect(address).await.is_err());
    assert!(
        !connection.is_closed(),
        "the connection was lent, not given"
    );
}

#[tokio::test]
async fn a_tunnel_says_why_the_other_end_does_not_answer() {
    let server = Server::start(Rules::default()).await;
    let closed = {
        let gone = TcpListener::bind("127.0.0.1:0").await.unwrap();
        gone.local_addr().unwrap().port()
    };
    let connection = server.connect().await;
    let tunnel = connection.tunnel("127.0.0.1", closed).await.unwrap();
    let mut stream = TcpStream::connect(tunnel.local_addr()).await.unwrap();
    let mut rest = Vec::new();
    let _ = timeout(Duration::from_secs(5), stream.read_to_end(&mut rest))
        .await
        .unwrap();
    for _ in 0..50 {
        if tunnel.last_problem().is_some() {
            break;
        }
        sleep(Duration::from_millis(20)).await;
    }
    let problem = tunnel.last_problem().unwrap();
    assert!(problem.contains("nothing answers there"), "{problem}");
}

#[tokio::test]
async fn a_tunnel_ends_with_its_connection() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let tunnel = connection.tunnel("127.0.0.1", 9).await.unwrap();
    assert!(!tunnel.is_closed());
    server.hang_up("bye").await;
    let why = timeout(Duration::from_secs(5), tunnel.closed())
        .await
        .unwrap();
    assert!(why.contains("bye"), "{why}");
    assert!(tunnel.is_closed());
}

#[tokio::test]
async fn a_port_in_use_says_so() {
    let server = Server::start(Rules::default()).await;
    let busy = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = busy.local_addr().unwrap().port();
    let connection = server.connect().await;
    let error = connection.forward(port, "127.0.0.1", 9).await.unwrap_err();
    assert!(
        error.to_string().contains("something else is using it"),
        "{error}"
    );
}
