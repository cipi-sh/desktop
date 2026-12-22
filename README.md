<p align="center">
  <a href="https://cipi.sh">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://cipi.sh/brand/cipi-logo-dark.svg">
      <img src="https://cipi.sh/brand/cipi-logo.svg" alt="Cipi" height="56">
    </picture>
  </a>
</p>

<h1 align="center">Cipi for desktop</h1>

<p align="center">
  Your projects on <code>.test</code>, your Cipi servers, and the passwords, terminals and databases in between. One app, for macOS and Linux.
</p>

<p align="center">
  <a href="https://github.com/cipi-sh/desktop/releases/latest"><strong>Download</strong></a> ·
  <a href="docs/README.md">Guides</a> ·
  <a href="CHANGELOG.md">What's new</a> ·
  <a href="https://cipi.sh/docs">Cipi documentation</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/sites-dark.png">
  <img src="docs/screenshots/sites-light.png" alt="Local: the sites of this computer on .test">
</picture>

<table>
  <tr>
    <td width="50%">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/server-app-dark.png">
      <img src="docs/screenshots/server-app-light.png" alt="Servers: the deploys of an app">
    </picture>
    </td>
    <td width="50%">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/terminal-dark.png">
      <img src="docs/screenshots/terminal-light.png" alt="SSH: a terminal on a production server">
    </picture>
    </td>
  </tr>
  <tr>
    <td>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/database-dark.png">
      <img src="docs/screenshots/database-light.png" alt="Databases: a table on a server, through SSH">
    </picture>
    </td>
    <td>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vault-dark.png">
      <img src="docs/screenshots/vault-light.png" alt="The vault: a password with two one-time codes">
    </picture>
    </td>
  </tr>
</table>

## What it does

[Cipi](https://cipi.sh) turns a VPS into a place for Laravel, PHP and Node apps. This is its desktop companion, for the whole life of an app.

- **[Local](docs/guide/desktop-app.md)**: every project in a folder at `https://<name>.test`, each with its own PHP and Node. MySQL, MariaDB, PostgreSQL, Redis, MongoDB, Meilisearch and S3 storage, without Docker. Mail capture, Xdebug, insights on slow and repeated queries, public links and phones on your network.
- **[Servers](docs/guide/servers.md)**: what [cipi/gui](https://github.com/cipi-sh/gui) does, without a panel to host. Apps, deploys with their live output, domains and certificates, `.env`, databases, backups, and the server itself, through the [Cipi API](https://github.com/cipi-sh/api).
- **[Vault](docs/guide/vault.md)**: passwords, one-time codes, [SSH connections](docs/guide/ssh.md) and [databases](docs/guide/databases.md), in projects, encrypted on your computer. With a terminal, SFTP, and a client for SQL and Redis that can go through SSH.
- **[Git](docs/guide/git.md)**: your repositories, and which server runs which branch.

Cipi stays CLI-first. All of Local is in the [`cipi-local`](docs/cli/README.md) command, and what the app does on a server you can still do with `cipi` over SSH. Removing the app leaves your projects and servers as they are.

## Install

| | |
|---|---|
| **macOS** 13 or later, Apple silicon | the `.dmg` of the [latest release](https://github.com/cipi-sh/desktop/releases/latest) |
| **Debian, Ubuntu** | the `.deb`, x86-64 or arm64 |
| **Fedora** | the `.rpm`, x86-64 or arm64 |
| **Arch** | the `.pkg.tar.zst`, x86-64 |
| **Without a screen** | `curl -fsSL https://raw.githubusercontent.com/cipi-sh/desktop/main/scripts/install.sh \| sh` |

Open it, and it asks what you came for. [Getting started](docs/guide/getting-started.md) has the rest, and [Coming from Cipi for Mac 2](docs/guide/upgrading-from-cipi-2.md) says what moves by itself.

## What stays on your computer

- **No account and no telemetry.** Cipi talks to your servers, to the providers you connect, and to GitHub for updates and downloads.
- **Nothing runs as root** in everyday use. Your password is asked once, to trust the local certificate authority, to resolve `.test` and to answer on ports 80 and 443. [Exactly what that does](docs/guide/elevation.md).
- **API tokens and the vault's key** are in the macOS Keychain, or in the keyring of your Linux desktop. The **vault** is one encrypted file. Give it a master password and nobody opens it without: not Cipi, not whoever signs in as you.
- **Updates are signed**, and are installed when you say so.

## How it is made

```mermaid
flowchart LR
  subgraph computer["Your computer"]
    app["<b>Cipi</b><br/>Tauri + Vue"]
    cli["<b>cipi-local</b>"]
    cipid["<b>cipid</b><br/>background service"]
    local["PHP-FPM · databases<br/>HTTP(S) proxy · DNS<br/>mail · insights"]
    vault[("vault")]
  end
  app -- "Unix socket" --> cipid
  cli -- "Unix socket" --> cipid
  cipid --> local
  app --> vault
  app -- "HTTPS, API token" --> servers["Cipi servers"]
  app -- "SSH" --> servers
  app -- HTTPS --> providers["Cloudflare, Hetzner, …"]
```

`cipid` owns the local environment, so sites keep answering when the window is closed. The other areas run in the app. It is all Rust, but for the interface.

| | |
|---|---|
| `crates/` | the libraries: most are pure logic, with I/O behind traits |
| `bin/` | `cipid`, `cipi-local`, and two small helpers: `cipi-helper` is the only thing that ever runs as root |
| `apps/desktop/` | the app: `src/` in Vue 3 and TypeScript, `src-tauri/` in Rust |
| `docs/` | the guides |

[CONTRIBUTING.md](CONTRIBUTING.md) says how to build, run and test it.

## Credits and licence

The local environment is based on [Yerd](https://github.com/forjedio/yerd) by [Forjed](https://github.com/forjedio), used under the MIT licence, and installs the builds of PHP, its extensions and the services that Forjed publishes. Thank you.

Cipi for desktop is [MIT licensed](LICENSE). [Third-party notices](THIRD-PARTY-NOTICES.md).
