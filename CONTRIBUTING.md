# Contributing

## What you need

- Rust, through [rustup](https://rustup.rs): the version in `rust-toolchain.toml`
  installs itself.
- Node 22.
- On Linux, the libraries Tauri builds against. On Debian and Ubuntu:

  ```bash
  sudo apt install build-essential libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev libdbus-1-dev libxdo-dev librsvg2-dev
  ```

## Run it

The daemon, then the app:

```bash
cargo run -p cipid
```

```bash
cd apps/desktop && npm install && npm run tauri dev
```

An installed Cipi uses the same folders and socket, so stop its service first. On
Linux the two can also run side by side: give yours other folders, in every
terminal you use for it.

```bash
export XDG_CONFIG_HOME=/tmp/cipi-dev/config XDG_DATA_HOME=/tmp/cipi-dev/data XDG_STATE_HOME=/tmp/cipi-dev/state XDG_CACHE_HOME=/tmp/cipi-dev/cache XDG_RUNTIME_DIR=/tmp/cipi-dev/run
```

The interface also runs in a browser against made-up data, which is the quickest
way to work on it: see [scripts/screenshots](scripts/screenshots/README.md).

## Before you open a pull request

```bash
cargo fmt --all --check
```

```bash
cargo clippy --workspace --all-targets -- -D warnings
```

```bash
cargo test --workspace
```

```bash
cd apps/desktop && npm test && npm run build
```

## How the code is arranged

- **Logic is pure, I/O is behind a trait.** A crate that decides something does not
  read files or the clock: it is given them, and is tested with fakes.
- **`cipid` owns the local environment.** The app and `cipi-local` are clients of
  its socket (`crates/cipi-ipc`), and neither does its work again.
- **Servers, Vault, Git and the Toolbox run in the app**, in `apps/desktop/src-tauri/src/areas`,
  each over crates of its own. Secrets stay on that side: the interface asks for an
  action, not for a token.
- **`cipi-helper` is the only code that runs as root.** It does one thing at a time
  and checks what it is given.
- No `unsafe`, and no `unwrap`, `expect`, `panic!` or indexing outside tests: the
  linter refuses them. TLS is rustls.
- Requests to the internet go through the configured proxy: use the factories in
  `bin/cipid/src/network.rs`, or the area's client.
- Everything a person reads is in English, short, and says what to do next.

Say what is new in `CHANGELOG.md`. Releases are described in
[docs/SIGNING.md](docs/SIGNING.md).
