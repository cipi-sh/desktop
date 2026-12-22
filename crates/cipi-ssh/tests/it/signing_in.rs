use std::sync::atomic::Ordering;
use std::sync::Arc;

use cipi_ssh::{
    connect, generate_key, install_public_key, Auth, HostKeys, Installed, KeyKind, NoHostKeys,
    Observer, Secret, Silent, SshError, Stage, Target,
};
use russh::MethodKind;

use crate::server::{known, options, Book, Rules, Server, User, CODE, PASSWORD, USER};

async fn try_with(
    target: &Target,
    keys: impl HostKeys + 'static,
    user: Arc<dyn Observer>,
) -> Result<(), SshError> {
    connect(target, Arc::new(keys), user, &options())
        .await
        .map(drop)
}

#[tokio::test]
async fn a_password_signs_in_and_every_stage_is_told() {
    let server = Server::start(Rules {
        banner: Some("Authorised use only".to_owned()),
        ..Rules::default()
    })
    .await;
    let user = User::saying(&[]);
    let target = server.target(Auth::Password(PASSWORD.into()));
    try_with(&target, server.known(), user.clone())
        .await
        .unwrap();
    let stages = user.stages.lock().unwrap();
    let names: Vec<_> = stages
        .iter()
        .map(|s| match s {
            Stage::Reaching { .. } => "reaching",
            Stage::Recognised { .. } => "recognised",
            Stage::Banner { text, .. } => text.trim(),
            Stage::SigningIn { method, .. } => method,
            Stage::SignedIn { .. } => "signed in",
        })
        .collect();
    assert_eq!(
        names,
        [
            "reaching",
            "recognised",
            "Authorised use only",
            "password",
            "signed in"
        ]
    );
}

#[tokio::test]
async fn an_unknown_host_key_is_shown_before_anything_is_sent() {
    let server = Server::start(Rules::default()).await;
    let user = User::saying(&[]);
    let target = server.target(Auth::Password(Secret::default()));
    let error = try_with(&target, NoHostKeys, user.clone())
        .await
        .unwrap_err();
    let SshError::HostKeyUnknown(key) = &error else {
        panic!("{error}");
    };
    assert_eq!(key.fingerprint, server.key.fingerprint);
    assert_eq!((key.host.as_str(), key.port), ("127.0.0.1", server.port));
    assert!(
        user.asked.lock().unwrap().is_empty(),
        "no password was asked"
    );
}

#[tokio::test]
async fn a_changed_host_key_is_refused() {
    let server = Server::start(Rules::default()).await;
    let other = generate_key(KeyKind::Ed25519, "", &Secret::default()).unwrap();
    let target = server.target(Auth::Password(PASSWORD.into()));
    let book = Book(vec![(server.port, known(&other))]);
    let error = try_with(&target, book, Arc::new(Silent)).await.unwrap_err();
    let SshError::HostKeyChanged { presented, known } = &error else {
        panic!("{error}");
    };
    assert_eq!(presented.fingerprint, server.key.fingerprint);
    assert_eq!(known.fingerprint, other.fingerprint);

    let mut revoked = crate::server::known(&server.key);
    revoked.revoked = true;
    let book = Book(vec![(server.port, revoked)]);
    let error = try_with(&target, book, Arc::new(Silent)).await.unwrap_err();
    assert!(matches!(error, SshError::HostKeyRevoked(_)), "{error}");
}

#[tokio::test]
async fn a_wrong_password_says_what_the_server_accepts() {
    let server = Server::start(Rules {
        methods: vec![MethodKind::PublicKey, MethodKind::Password],
        ..Rules::default()
    })
    .await;
    let target = server.target(Auth::Password("wrong".into()));
    let error = try_with(&target, server.known(), Arc::new(Silent))
        .await
        .unwrap_err();
    let SshError::AuthFailed {
        accepted, tried, ..
    } = &error
    else {
        panic!("{error}");
    };
    assert_eq!(accepted, &["publickey", "password"]);
    assert_eq!(tried, &["a password"]);
    assert!(!format!("{error} {error:?}").contains("wrong"));
}

#[tokio::test]
async fn a_password_can_be_typed_again() {
    let server = Server::start(Rules::default()).await;
    let user = User::saying(&["still wrong", PASSWORD]);
    let target = server.target(Auth::Password("wrong".into()));
    try_with(&target, server.known(), user.clone())
        .await
        .unwrap();
    let titles: Vec<_> = user
        .asked
        .lock()
        .unwrap()
        .iter()
        .map(|q| q.title.clone())
        .collect();
    assert_eq!(
        titles,
        [
            "The saved password was not accepted",
            "Wrong password, try again"
        ]
    );
    assert_eq!(user.labels()[0], format!("Password for {USER}@127.0.0.1"));
}

#[tokio::test]
async fn a_missing_password_is_asked_for_or_named() {
    let server = Server::start(Rules::default()).await;
    let target = server.target(Auth::Password(Secret::default()));
    let user = User::saying(&[PASSWORD]);
    try_with(&target, server.known(), user).await.unwrap();
    let error = try_with(&target, server.known(), Arc::new(Silent))
        .await
        .unwrap_err();
    assert!(matches!(error, SshError::NeedsAnswer { .. }), "{error}");
    let error = try_with(&target, server.known(), User::saying(&[]))
        .await
        .unwrap_err();
    assert!(matches!(error, SshError::Cancelled), "{error}");
}

#[tokio::test]
async fn a_password_answers_a_server_that_only_asks_questions() {
    let server = Server::start(Rules {
        methods: vec![MethodKind::KeyboardInteractive],
        ..Rules::default()
    })
    .await;
    let target = server.target(Auth::Password(PASSWORD.into()));
    try_with(&target, server.known(), Arc::new(Silent))
        .await
        .unwrap();
}

#[tokio::test]
async fn a_key_then_a_code() {
    let key = generate_key(KeyKind::Ed25519, "laptop", &Secret::default()).unwrap();
    let server = Server::start(Rules {
        keys: vec![key.public_key.clone()],
        code: true,
        ..Rules::default()
    })
    .await;
    let target = server.target(Auth::Key {
        name: "laptop".to_owned(),
        private_key: key.private_key.clone(),
        passphrase: Secret::default(),
    });
    let user = User::saying(&[CODE]);
    try_with(&target, server.known(), user.clone())
        .await
        .unwrap();
    assert_eq!(user.labels(), ["Verification code:"]);
    let error = try_with(&target, server.known(), Arc::new(Silent))
        .await
        .unwrap_err();
    let SshError::NeedsAnswer { what, .. } = &error else {
        panic!("{error}");
    };
    assert_eq!(what, "verification code");
}

#[tokio::test]
async fn keys_of_every_kind_sign_in() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    drop(connection);
    for kind in [KeyKind::Ed25519, KeyKind::Ecdsa] {
        let key = generate_key(kind, "laptop", &"open sesame".into()).unwrap();
        let server = Server::start(Rules {
            keys: vec![key.public_key.clone()],
            methods: vec![MethodKind::PublicKey],
            ..Rules::default()
        })
        .await;
        let with = |passphrase: &str| {
            server.target(Auth::Key {
                name: "laptop".to_owned(),
                private_key: key.private_key.clone(),
                passphrase: passphrase.into(),
            })
        };
        try_with(&with("open sesame"), server.known(), Arc::new(Silent))
            .await
            .unwrap();
        let user = User::saying(&["nope", "open sesame"]);
        try_with(&with(""), server.known(), user.clone())
            .await
            .unwrap();
        assert_eq!(
            user.labels(),
            ["Passphrase for laptop", "Passphrase for laptop"]
        );
        let error = try_with(&with("nope"), server.known(), Arc::new(Silent))
            .await
            .unwrap_err();
        assert!(
            matches!(error, SshError::KeyPassphrase { wrong: true, .. }),
            "{error}"
        );
    }
}

#[tokio::test]
async fn a_key_file_signs_in_and_a_missing_one_says_so() {
    let key = generate_key(KeyKind::Ed25519, "laptop", &Secret::default()).unwrap();
    let server = Server::start(Rules {
        keys: vec![key.public_key.clone()],
        ..Rules::default()
    })
    .await;
    let path = server.home.path().join("id_ed25519");
    std::fs::write(&path, key.private_key.expose()).unwrap();
    let file = |path: &std::path::Path| {
        server.target(Auth::KeyFile {
            path: path.display().to_string(),
            passphrase: Secret::default(),
        })
    };
    try_with(&file(&path), server.known(), Arc::new(Silent))
        .await
        .unwrap();
    let agent = server.target(Auth::Agent {
        socket: Some(server.home.path().join("no-agent")),
        files: vec![server.home.path().join("id_rsa"), path.clone()],
    });
    try_with(&agent, server.known(), Arc::new(Silent))
        .await
        .unwrap();
    let error = try_with(
        &file(&path.with_extension("gone")),
        server.known(),
        Arc::new(Silent),
    )
    .await
    .unwrap_err();
    assert!(matches!(error, SshError::KeyFile { .. }), "{error}");
}

#[tokio::test]
async fn no_agent_and_no_key_says_so() {
    let server = Server::start(Rules::default()).await;
    let target = server.target(Auth::Agent {
        socket: Some(server.home.path().join("no-agent")),
        files: Vec::new(),
    });
    let error = try_with(&target, server.known(), Arc::new(Silent))
        .await
        .unwrap_err();
    assert!(matches!(error, SshError::NoAgent), "{error}");
    let user = User::saying(&[PASSWORD]);
    try_with(&target, server.known(), user.clone())
        .await
        .unwrap();
    assert_eq!(user.labels(), [format!("Password for {USER}@127.0.0.1")]);
}

#[tokio::test]
async fn jump_hosts_are_gone_through_in_order() {
    let outer = Server::start(Rules::default()).await;
    let middle = Server::start(Rules::default()).await;
    let inner = Server::start(Rules::default()).await;
    let auth = || Auth::Password(PASSWORD.into());
    let target = inner
        .target(auth())
        .through(middle.target(auth()).through(outer.target(auth())));
    let book = || {
        Book(vec![
            (outer.port, known(&outer.key)),
            (middle.port, known(&middle.key)),
            (inner.port, known(&inner.key)),
        ])
    };
    let connection = connect(&target, Arc::new(book()), Arc::new(Silent), &options())
        .await
        .unwrap();
    let said = connection.exec("echo there", b"").await.unwrap();
    assert_eq!(said.text(), "there");
    for server in [&outer, &middle, &inner] {
        assert_eq!(server.connections.load(Ordering::SeqCst), 1);
    }

    let error = try_with(
        &inner
            .target(auth())
            .through(outer.target(Auth::Password("wrong".into()))),
        book(),
        Arc::new(Silent),
    )
    .await
    .unwrap_err();
    assert!(matches!(error, SshError::Through { .. }), "{error}");
}

#[tokio::test]
async fn a_jump_host_that_can_not_get_there_says_so() {
    let outer = Server::start(Rules {
        forwards: false,
        ..Rules::default()
    })
    .await;
    let auth = || Auth::Password(PASSWORD.into());
    let target = Target::new("10.0.0.9", 22, USER, auth()).through(outer.target(auth()));
    let error = try_with(&target, outer.known(), Arc::new(Silent))
        .await
        .unwrap_err();
    let SshError::Forward { host, reason, .. } = &error else {
        panic!("{error}");
    };
    assert_eq!(host, "10.0.0.9");
    assert_eq!(reason, "its settings do not allow it");
}

#[tokio::test]
async fn something_that_is_not_ssh_says_so() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let _ =
                tokio::io::AsyncWriteExt::write_all(&mut stream, b"HTTP/1.1 400 Bad\r\n\r\n").await;
        }
    });
    let target = Target::new("127.0.0.1", port, USER, Auth::Password(PASSWORD.into()));
    let error = try_with(&target, NoHostKeys, Arc::new(Silent))
        .await
        .unwrap_err();
    assert_eq!(error.code(), "handshake", "{error}");
}

#[tokio::test]
async fn a_public_key_is_installed_once() {
    let server = Server::start(Rules::default()).await;
    let connection = server.connect().await;
    let key = generate_key(KeyKind::Ed25519, "it's my laptop", &Secret::default()).unwrap();
    let ssh = server.home.path().join(".ssh");
    std::fs::create_dir(&ssh).unwrap();
    std::fs::write(ssh.join("authorized_keys"), "ssh-ed25519 AAAAother other").unwrap();
    let install = || install_public_key(&connection, &key.public_key);
    assert_eq!(install().await.unwrap(), Installed::Added);
    assert_eq!(install().await.unwrap(), Installed::Present);
    let text = std::fs::read_to_string(ssh.join("authorized_keys")).unwrap();
    assert_eq!(
        text,
        format!("ssh-ed25519 AAAAother other\n{}\n", key.public_key)
    );
    let mode = |path: &std::path::Path| {
        std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(path).unwrap().permissions())
            & 0o777
    };
    assert_eq!(mode(&ssh), 0o700);
    assert_eq!(mode(&ssh.join("authorized_keys")), 0o600);
    let error = install_public_key(&connection, "nonsense")
        .await
        .unwrap_err();
    assert!(matches!(error, SshError::KeyUnreadable(_)), "{error}");
}
