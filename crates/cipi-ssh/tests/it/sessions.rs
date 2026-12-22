use std::time::Duration;

use cipi_ssh::{ShellEvent, ShellOptions, ShellOutput, SshError};
use tokio::time::timeout;

use crate::server::{Rules, Server};

/// Reads until the terminal has shown some text.
async fn until(output: &mut ShellOutput, text: &str) -> String {
    let mut seen = Vec::new();
    timeout(Duration::from_secs(5), async {
        loop {
            match output.next().await {
                Ok(Some(ShellEvent::Output(data))) => seen.extend_from_slice(&data),
                other => panic!("{other:?} after {:?}", String::from_utf8_lossy(&seen)),
            }
            if String::from_utf8_lossy(&seen).contains(text) {
                return;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("no {text:?}"));
    String::from_utf8(seen).unwrap()
}

#[tokio::test]
async fn a_terminal_echoes_resizes_and_exits() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let mut shell = connection
        .shell(&ShellOptions {
            columns: 100,
            rows: 30,
            directory: String::new(),
        })
        .await
        .unwrap();
    until(&mut shell.output, "[100x30]$ ").await;
    shell.input.write("perché\r").await.unwrap();
    until(&mut shell.output, "perché").await;
    shell.input.resize(120, 40).await.unwrap();
    until(&mut shell.output, "[120x40]").await;
    shell.input.write("exit 3\r").await.unwrap();
    until(&mut shell.output, "exit 3").await;
    assert_eq!(
        shell.output.next().await.unwrap(),
        Some(ShellEvent::Exit {
            status: Some(3),
            signal: None
        })
    );
    assert_eq!(shell.output.next().await.unwrap(), None);
    assert!(
        !connection.is_closed(),
        "the connection outlives a terminal"
    );
}

#[tokio::test]
async fn a_terminal_can_start_in_a_folder() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let mut shell = connection
        .shell(&ShellOptions {
            directory: "/var/www".to_owned(),
            ..ShellOptions::default()
        })
        .await
        .unwrap();
    until(&mut shell.output, "cd '/var/www'; exec $SHELL -l").await;
}

#[tokio::test]
async fn a_lost_connection_ends_the_terminal_with_the_reason() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let mut shell = connection.shell(&ShellOptions::default()).await.unwrap();
    until(&mut shell.output, "$ ").await;
    server.hang_up("restarting for updates").await;
    let error = timeout(Duration::from_secs(5), shell.output.next())
        .await
        .unwrap()
        .unwrap_err();
    assert!(matches!(error, SshError::Closed(_)), "{error}");
    assert!(
        error.to_string().contains("restarting for updates"),
        "{error}"
    );
    assert!(connection.is_closed());
    let error = connection.exec("true", b"").await.unwrap_err();
    assert!(matches!(error, SshError::Closed(_)), "{error}");
}

#[tokio::test]
async fn a_command_gives_its_output_and_status() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let said = connection
        .exec("cat; echo oops >&2; exit 4", b"hello\n")
        .await
        .unwrap();
    assert_eq!(said.text(), "hello");
    assert_eq!(said.stderr, b"oops\n");
    assert_eq!(said.status, Some(4));
    assert!(!said.success());
}

#[tokio::test]
async fn several_things_share_one_connection() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let mut shell = connection.shell(&ShellOptions::default()).await.unwrap();
    until(&mut shell.output, "$ ").await;
    let files = connection.files().await.unwrap();
    assert!(files.list("~").await.unwrap().entries.is_empty());
    drop(connection);
    shell.input.write("still here").await.unwrap();
    until(&mut shell.output, "still here").await;
    assert_eq!(
        server.connections.load(std::sync::atomic::Ordering::SeqCst),
        1
    );
}
