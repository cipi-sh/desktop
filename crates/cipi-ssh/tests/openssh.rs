//! The library against OpenSSH itself: `sshd` on a port of its own, with keys,
//! an agent and a `known_hosts` made by OpenSSH's tools. It needs those tools,
//! so it only runs when asked:
//!
//! ```sh
//! cargo test -p cipi-ssh --test openssh -- --ignored
//! ```
#![cfg(unix)]
#![allow(clippy::unwrap_used, clippy::panic, clippy::indexing_slicing)]

use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use cipi_ssh::{
    connect, generate_key, import_key, install_public_key, open_tunnel, Auth, Conflict, Connection,
    Counters, HostKeys, Installed, KeyKind, KnownHostsFile, NoHostKeys, Options, Secret,
    ShellEvent, ShellOptions, Silent, SshError, Target,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

/// A process that ends with the test.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct OpenSsh {
    dir: tempfile::TempDir,
    port: u16,
    user: String,
    _sshd: Running,
}

fn run(program: &str, args: &[&str]) -> String {
    let done = Command::new(program).args(args).output().unwrap();
    assert!(
        done.status.success(),
        "{program} {args:?}: {}",
        String::from_utf8_lossy(&done.stderr)
    );
    String::from_utf8(done.stdout).unwrap().trim().to_owned()
}

fn keygen(path: &Path, args: &[&str]) {
    let path = path.to_str().unwrap();
    let mut all = vec!["-q", "-f", path, "-C", "test"];
    all.extend(args);
    run("ssh-keygen", &all);
}

impl OpenSsh {
    fn start(more: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        let port = {
            let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            free.local_addr().unwrap().port()
        };
        for kind in ["ed25519", "ecdsa", "rsa"] {
            keygen(&at(&format!("host_{kind}")), &["-t", kind, "-N", ""]);
        }
        fs::write(at("authorized_keys"), "").unwrap();
        let mut config = format!(
            "Port {port}\nListenAddress 127.0.0.1\nPidFile none\nStrictModes no\nUsePAM no\n\
             PermitRootLogin yes\nAuthorizedKeysFile {}\nSubsystem sftp internal-sftp\n{more}\n",
            at("authorized_keys").display()
        );
        for kind in ["ed25519", "ecdsa", "rsa"] {
            writeln!(config, "HostKey {}", at(&format!("host_{kind}")).display()).unwrap();
        }
        fs::write(at("sshd_config"), config).unwrap();
        let _ = fs::create_dir_all("/run/sshd");
        let sshd = ["/usr/sbin/sshd", "/usr/local/sbin/sshd"]
            .into_iter()
            .find(|p| Path::new(p).exists())
            .unwrap();
        let log = fs::File::create(at("log")).unwrap();
        let child = Command::new(sshd)
            .args(["-D", "-e", "-f"])
            .arg(at("sshd_config"))
            .stderr(Stdio::from(log))
            .spawn()
            .unwrap();
        for _ in 0..100 {
            if std::net::TcpStream::connect(("127.0.0.1", port)).is_ok() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        Self {
            port,
            user: run("id", &["-un"]),
            _sshd: Running(child),
            dir,
        }
    }

    fn at(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    fn allow(&self, public: &Path) {
        let mut text = fs::read_to_string(self.at("authorized_keys")).unwrap();
        text.push_str(&fs::read_to_string(public).unwrap());
        fs::write(self.at("authorized_keys"), text).unwrap();
    }

    fn target(&self, auth: Auth) -> Target {
        Target::new("127.0.0.1", self.port, &self.user, auth)
    }

    /// The host keys as `ssh-keyscan -H` records them: hashed.
    fn known(&self) -> KnownHostsFile {
        let port = self.port.to_string();
        let text = run("ssh-keyscan", &["-H", "-p", &port, "127.0.0.1"]);
        assert!(text.contains("|1|"), "{text}");
        KnownHostsFile::parse("known_hosts", &text)
    }

    async fn connect(&self) -> Connection {
        let path = self.at("me");
        if !path.exists() {
            keygen(&path, &["-t", "ed25519", "-N", ""]);
            self.allow(&self.at("me.pub"));
        }
        self.sign_in(Auth::KeyFile {
            path: path.display().to_string(),
            passphrase: Secret::default(),
        })
        .await
        .unwrap()
    }

    async fn sign_in(&self, auth: Auth) -> Result<Connection, SshError> {
        connect(
            &self.target(auth),
            Arc::new(self.known()),
            Arc::new(Silent),
            &Options::default(),
        )
        .await
    }
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn keys_made_by_ssh_keygen_sign_in() {
    let server = OpenSsh::start("");
    let kinds: &[(&str, &[&str])] = &[
        ("ed25519", &["-t", "ed25519", "-N", ""]),
        ("ed25519-locked", &["-t", "ed25519", "-N", "open sesame"]),
        ("ecdsa", &["-t", "ecdsa", "-N", ""]),
        ("ecdsa-521", &["-t", "ecdsa", "-b", "521", "-N", ""]),
        ("ecdsa-pem", &["-t", "ecdsa", "-m", "PEM", "-N", ""]),
        ("rsa", &["-t", "rsa", "-N", ""]),
        ("rsa-pem", &["-t", "rsa", "-m", "PEM", "-N", ""]),
        (
            "rsa-pem-locked",
            &["-t", "rsa", "-m", "PEM", "-N", "open sesame"],
        ),
        ("rsa-pkcs8", &["-t", "rsa", "-m", "PKCS8", "-N", ""]),
        (
            "rsa-pkcs8-locked",
            &["-t", "rsa", "-m", "PKCS8", "-N", "open sesame"],
        ),
    ];
    for (name, args) in kinds {
        let path = server.at(name);
        keygen(&path, args);
        server.allow(&path.with_extension("pub"));
        let passphrase = if name.ends_with("locked") {
            "open sesame"
        } else {
            ""
        };
        let text = fs::read_to_string(&path).unwrap();
        let key = import_key(&text, &passphrase.into()).unwrap_or_else(|e| panic!("{name}: {e}"));
        let said = run(
            "ssh-keygen",
            &["-lf", path.with_extension("pub").to_str().unwrap()],
        );
        assert!(said.contains(&key.fingerprint), "{name}: {said}");
        let connection = server
            .sign_in(Auth::Key {
                name: (*name).to_owned(),
                private_key: key.private_key,
                passphrase: passphrase.into(),
            })
            .await
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        let said = connection.exec("echo in", b"").await.unwrap();
        assert_eq!(said.text(), "in");
    }
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn keys_made_here_are_read_by_openssh() {
    let dir = tempfile::tempdir().unwrap();
    for (name, kind, passphrase) in [
        ("a", KeyKind::Ed25519, ""),
        ("b", KeyKind::Ecdsa, ""),
        ("c", KeyKind::Ed25519, "open sesame"),
    ] {
        let key = generate_key(kind, "from cipi", &passphrase.into()).unwrap();
        let path = dir.path().join(name);
        fs::write(&path, key.private_key.expose()).unwrap();
        std::os::unix::fs::PermissionsExt::set_mode(
            &mut fs::metadata(&path).unwrap().permissions(),
            0o600,
        );
        run("chmod", &["600", path.to_str().unwrap()]);
        let public = run(
            "ssh-keygen",
            &["-y", "-P", passphrase, "-f", path.to_str().unwrap()],
        );
        assert_eq!(public, key.public_key);
    }
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn the_agent_signs_with_the_right_key_among_others() {
    let server = OpenSsh::start("");
    let socket = server.at("agent");
    let child = Command::new("ssh-agent")
        .args(["-D", "-a"])
        .arg(&socket)
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let _agent = Running(child);
    while !socket.exists() {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let add = |path: &Path| {
        let done = Command::new("ssh-add")
            .arg("-q")
            .arg(path)
            .env("SSH_AUTH_SOCK", &socket)
            .status()
            .unwrap();
        assert!(done.success());
    };
    let auth = || Auth::Agent {
        socket: Some(socket.clone()),
        files: Vec::new(),
    };
    let error = server.sign_in(auth()).await.unwrap_err();
    assert!(matches!(error, SshError::AgentEmpty), "{error}");
    for name in ["other", "another"] {
        keygen(&server.at(name), &["-t", "ed25519", "-N", ""]);
        add(&server.at(name));
    }
    let error = server.sign_in(auth()).await.unwrap_err();
    assert_eq!(error.code(), "auth_failed", "{error}");
    keygen(&server.at("right"), &["-t", "rsa", "-N", ""]);
    server.allow(&server.at("right.pub"));
    add(&server.at("right"));
    server.sign_in(auth()).await.unwrap();
    for i in 0..8 {
        let path = server.at(&format!("more{i}"));
        keygen(&path, &["-t", "ed25519", "-N", ""]);
    }
    let _ = Command::new("ssh-add")
        .args(["-q", "-D"])
        .env("SSH_AUTH_SOCK", &socket)
        .status();
    for i in 0..8 {
        add(&server.at(&format!("more{i}")));
    }
    add(&server.at("right"));
    let error = server.sign_in(auth()).await.unwrap_err();
    assert!(
        error.to_string().contains("choose the key to use"),
        "{error}"
    );
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn host_keys_are_judged_by_known_hosts() {
    let server = OpenSsh::start("");
    server.connect().await;
    let target = server.target(Auth::agent());
    let error = connect(
        &target,
        Arc::new(NoHostKeys),
        Arc::new(Silent),
        &Options::default(),
    )
    .await
    .unwrap_err();
    let shown = error.host_key().unwrap();
    let said = run(
        "ssh-keygen",
        &["-lf", server.at("host_ed25519.pub").to_str().unwrap()],
    );
    assert!(said.contains(&shown.fingerprint), "{said}");

    let only = |kind: &str| {
        let public = fs::read_to_string(server.at(&format!("host_{kind}.pub"))).unwrap();
        KnownHostsFile::parse(
            "known_hosts",
            &format!("[127.0.0.1]:{} {public}", server.port),
        )
    };
    let mine = || Auth::KeyFile {
        path: server.at("me").display().to_string(),
        passphrase: Secret::default(),
    };
    for kind in ["rsa", "ecdsa", "ed25519"] {
        let keys: Arc<dyn HostKeys> = Arc::new(only(kind));
        connect(
            &server.target(mine()),
            keys,
            Arc::new(Silent),
            &Options::default(),
        )
        .await
        .unwrap_or_else(|e| panic!("{kind}: {e}"));
    }
    let stranger = OpenSsh::start("");
    let public = fs::read_to_string(stranger.at("host_ed25519.pub")).unwrap();
    let text = format!("[127.0.0.1]:{} {public}", server.port);
    let keys = Arc::new(KnownHostsFile::parse("known_hosts", &text));
    let error = connect(
        &server.target(mine()),
        keys,
        Arc::new(Silent),
        &Options::default(),
    )
    .await
    .unwrap_err();
    assert!(matches!(error, SshError::HostKeyChanged { .. }), "{error}");
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn a_terminal_is_a_real_one() {
    let server = OpenSsh::start("AcceptEnv LANG LC_*");
    let connection = server.connect().await;
    let folder = server.at("it's a folder");
    fs::create_dir(&folder).unwrap();
    let mut shell = connection
        .shell(&ShellOptions {
            columns: 101,
            rows: 37,
            directory: folder.display().to_string(),
        })
        .await
        .unwrap();
    shell.input.resize(120, 40).await.unwrap();
    shell
        .input
        .write("echo \"$TERM $LANG $(stty size) $(pwd)\"; exit 7\n")
        .await
        .unwrap();
    let mut seen = Vec::new();
    let status = loop {
        match tokio::time::timeout(Duration::from_secs(10), shell.output.next())
            .await
            .unwrap()
            .unwrap()
        {
            Some(ShellEvent::Output(data)) => seen.extend_from_slice(&data),
            Some(ShellEvent::Exit { status, .. }) => break status,
            None => panic!("no exit"),
        }
    };
    let seen = String::from_utf8_lossy(&seen);
    let expected = format!("xterm-256color C.UTF-8 40 120 {}", folder.display());
    assert!(seen.contains(&expected), "{seen}");
    assert_eq!(status, Some(7));
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn files_go_both_ways() {
    let server = OpenSsh::start("");
    let connection = server.connect().await;
    let files = connection.files().await.unwrap();
    let there = server.at("there");
    fs::create_dir(&there).unwrap();
    let here = tempfile::tempdir().unwrap();
    let site = here.path().join("site");
    fs::create_dir(&site).unwrap();
    let big: Vec<u8> = (0..16_000_000_u32).flat_map(u32::to_le_bytes).collect();
    fs::write(site.join("big.bin"), &big).unwrap();
    for i in 0..200 {
        fs::write(site.join(format!("{i}.txt")), i.to_string()).unwrap();
    }
    let go = CancellationToken::new();
    let started = Instant::now();
    let folder = there.display().to_string();
    files
        .upload(&[site], &folder, Conflict::Skip, &Counters::default(), &go)
        .await
        .unwrap();
    eprintln!("up: {:?}", started.elapsed());
    assert_eq!(fs::read(there.join("site/big.bin")).unwrap(), big);
    let started = Instant::now();
    let back = here.path().join("back");
    fs::create_dir(&back).unwrap();
    let source = format!("{folder}/site");
    files
        .download(
            std::slice::from_ref(&source),
            &back,
            Conflict::Skip,
            &Counters::default(),
            &go,
        )
        .await
        .unwrap();
    eprintln!("down: {:?}", started.elapsed());
    assert_eq!(fs::read(back.join("site/big.bin")).unwrap(), big);
    assert_eq!(fs::read_dir(back.join("site")).unwrap().count(), 201);
    let listing = files.list(&source).await.unwrap();
    assert_eq!(listing.entries.len(), 201);
    assert_eq!(listing.entries[0].owner, server.user);
    assert!(files.free_space(&source).await.is_some());
    files
        .write_text(&format!("{source}/0.txt"), "changed", false, None)
        .await
        .unwrap();
    assert_eq!(
        fs::read_to_string(there.join("site/0.txt")).unwrap(),
        "changed"
    );
    files
        .remove(&[source], &Counters::default(), &go)
        .await
        .unwrap();
    assert!(!there.join("site").exists());
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn a_tunnel_goes_through_a_jump_host() {
    let outer = OpenSsh::start("");
    let inner = OpenSsh::start("");
    outer.connect().await;
    inner.connect().await;
    let mine = |server: &OpenSsh| {
        server.target(Auth::KeyFile {
            path: server.at("me").display().to_string(),
            passphrase: Secret::default(),
        })
    };
    let keys: Vec<Box<dyn HostKeys>> = vec![Box::new(outer.known()), Box::new(inner.known())];
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            stream.write_all(b"8.4.3-MySQL").await.unwrap();
        }
    });
    let tunnel = open_tunnel(
        &mine(&inner).through(mine(&outer)),
        Arc::new(keys),
        &Options::default(),
        "127.0.0.1",
        port,
    )
    .await
    .unwrap();
    let mut said = String::new();
    tokio::net::TcpStream::connect(tunnel.local_addr())
        .await
        .unwrap()
        .read_to_string(&mut said)
        .await
        .unwrap();
    assert_eq!(said, "8.4.3-MySQL");
}

#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn what_sshd_forbids_is_said() {
    let server = OpenSsh::start("AllowTcpForwarding no\nMaxSessions 1\nBanner none");
    let connection = server.connect().await;
    let tunnel = connection.tunnel("127.0.0.1", 9).await.unwrap();
    let mut stream = tokio::net::TcpStream::connect(tunnel.local_addr())
        .await
        .unwrap();
    let mut rest = Vec::new();
    let _ = stream.read_to_end(&mut rest).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    let problem = tunnel.last_problem().unwrap();
    assert!(problem.contains("do not allow"), "{problem}");
    let _shell = connection.shell(&ShellOptions::default()).await.unwrap();
    let error = connection
        .shell(&ShellOptions::default())
        .await
        .unwrap_err();
    assert!(error.to_string().contains("no more sessions"), "{error}");
}

/// The script runs in the home of whoever runs the test, so it is given
/// another one.
#[tokio::test]
#[ignore = "needs OpenSSH"]
async fn an_installed_key_signs_in() {
    let home = tempfile::tempdir().unwrap();
    let home = home.path();
    let own = OpenSsh::start(&format!("SetEnv HOME={}", home.display()));
    let connection = own.connect().await;
    let key = generate_key(KeyKind::Ed25519, "new", &Secret::default()).unwrap();
    if connection.exec("echo $HOME", b"").await.unwrap().text() != home.display().to_string() {
        eprintln!("skipped: sshd does not let the home be changed");
        return;
    }
    assert_eq!(
        install_public_key(&connection, &key.public_key)
            .await
            .unwrap(),
        Installed::Added
    );
    assert_eq!(
        install_public_key(&connection, &key.public_key)
            .await
            .unwrap(),
        Installed::Present
    );
    own.allow(&home.join(".ssh/authorized_keys"));
    own.sign_in(Auth::Key {
        name: "new".to_owned(),
        private_key: key.private_key,
        passphrase: Secret::default(),
    })
    .await
    .unwrap();
}
