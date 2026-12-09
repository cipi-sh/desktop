<p align="center">
  <a href="https://cipi.sh">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://cipi.sh/brand/cipi-logo-dark.svg">
      <img src="https://cipi.sh/brand/cipi-logo.svg" alt="Cipi" height="56">
    </picture>
  </a>
</p>

<h1 align="center">Cipi for Mac</h1>

<p align="center">
  Your Cipi servers, a local environment that matches them, and every branch on its way to production — in one native app.
</p>

<p align="center">
  <a href="https://github.com/cipi-sh/desktop/releases/latest"><strong>Download</strong></a> ·
  <a href="CHANGELOG.md">What's new</a> ·
  <a href="https://cipi.sh/docs">Cipi documentation</a>
</p>

<p align="center"><img alt="The dashboard of Cipi for Mac with three servers" src="docs/screenshots/dashboard.webp"></p>

## What it is

[Cipi](https://cipi.sh) turns a VPS into a place for Laravel, PHP and Node apps, driven by one CLI. **Cipi for Mac** is its desktop companion, for the whole life of an app:

- **Servers** — everything [cipi/gui](https://github.com/cipi-sh/gui) does for one operator, through the [Cipi REST API](https://github.com/cipi-sh/api) of each server: apps, deploys, databases, backups, previews of a branch, the server itself. No panel to host.
- **Local** — your projects on `https://<name>.test` with the stack of the server they will run on: the same PHP, **MariaDB 11.4** compiled for the Mac, PostgreSQL, Valkey, nginx. A replacement for Herd or Valet that does not drift from production.
- **Git** — a Git manager that knows your servers: each branch here, on origin, and which Cipi app serves which commit of it.
- **Integrations** — the providers around your servers (Cloudflare, Hackly, DigitalOcean, Hetzner, Postmark… 28 in all) in the same window.

Cipi stays CLI-first: everything the app does against a server can still be done with `cipi` over SSH, the app keeps nothing about a server but its API token — in your **macOS Keychain**, shared with [cipi-cli](https://github.com/cipi-sh/cli) — and removing the app leaves every server untouched.

## A tour

### Servers

<table>
<tr>
<td width="50%"><img alt="The apps of a server, a preview under the app it comes from" src="docs/screenshots/apps.webp"><br><sub><b>Apps</b> of every server in one list — Laravel, Node, WordPress, Symfony, Laravel Rust and Go, custom PHP — each preview of a branch under its app.</sub></td>
<td width="50%"><img alt="Deploy audit of an app" src="docs/screenshots/app-deploy.webp"><br><sub><b>Deploy</b>, roll back, read the hash-chained audit: who deployed what, from where, how long it took.</sub></td>
</tr>
<tr>
<td><img alt="A deploy with its live output" src="docs/screenshots/job-deploy.webp"><br><sub><b>Jobs</b> follow live; send one to the background and macOS tells you when it ends.</sub></td>
<td><img alt="The create form with the types of app" src="docs/screenshots/new-app.webp"><br><sub><b>New app</b>: the type picker, with the options each type takes.</sub></td>
</tr>
<tr>
<td><img alt="The previews of an app" src="docs/screenshots/app-previews.webp"><br><sub><b>Previews</b>: a branch on an address of its own, with its own database and HTTPS, removed when the branch is.</sub></td>
<td><img alt="The domain of a server" src="docs/screenshots/server-domain.webp"><br><sub><b>Server → Domain</b>: one wildcard record for every app's webhook and the previews.</sub></td>
</tr>
</table>

Also: domains and SSL, redirects and proxies, `cipi.yml` plan and apply, the `.env` editor, Composer `auth.json`, Artisan and whitelisted commands, basic auth, logs with live mode; databases (back up, restore a dump from your Mac, rotate passwords); the server's disk, PHP and Node versions, backups, services, healthchecks, monitor, email notifications, SSH keys, search, packages, Zero Trust and API whitelist.

### This Mac

<table>
<tr>
<td width="50%"><img alt="Local sites on .test" src="docs/screenshots/local.webp"><br><sub><b>Local</b>: parked and linked projects on <code>.test</code>, PHP per site from <code>cipi.yml</code>, a site bound to its Cipi app deploys it in one click.</sub></td>
<td width="50%"><img alt="The mail catcher" src="docs/screenshots/local-mail.webp"><br><sub><b>Mail</b> your sites send stops here — an inbox per <code>MAIL_USERNAME</code>. <code>dump()</code>, <code>dd()</code> and logs have their tabs too.</sub></td>
</tr>
<tr>
<td colspan="2"><img alt="The Git manager next to the apps of the servers" src="docs/screenshots/git.webp"><br><sub><b>Git</b>: your branches, origin's, and what each Cipi app and preview built from the repository serves — with what a deploy would put live, before it does.</sub></td>
</tr>
</table>

### Integrations

<table>
<tr>
<td width="50%"><img alt="The providers" src="docs/screenshots/integrations.webp"><br><sub><b>Integrations</b>: 28 providers — clouds, DNS, storage, email, monitoring, security. Credentials are checked, then kept in the Keychain.</sub></td>
<td width="50%"><img alt="Cloudflare zones" src="docs/screenshots/infrastructure.webp"><br><sub><b>Infrastructure</b>: each connected provider has its page — here Cloudflare's zones, their records, rules, Workers, Pages, R2 and tunnels.</sub></td>
</tr>
</table>

<sub>The screenshots show the interface against the demo servers of cipi/gui.</sub>

## How it works

```mermaid
flowchart LR
  subgraph mac["Your Mac"]
    app["<b>Cipi.app</b><br/>Tauri window"]
    cli["<b>cipi-cli</b>"]
    cipid["<b>cipid</b><br/>LaunchAgent"]
    keychain[("Keychain")]
    local["Local environment<br/>nginx · PHP-FPM 8.1–8.6<br/>MariaDB · PostgreSQL · Valkey<br/>.test DNS · CA · mail"]
    git["git"]
    conn["Connectors"]
    app -- "Unix socket" --> cipid
    cli -- "Unix socket" --> cipid
    cipid --> local
    cipid --> git
    cipid --> conn
    cipid -. tokens .-> keychain
    cli -. tokens .-> keychain
  end
  cipid -- "HTTPS · API token" --> servers["Cipi servers<br/>REST API"]
  conn -- HTTPS --> providers["Cloudflare, Hackly, …"]
  app -- "signed updates" --> releases["GitHub releases"]
```

- **The window** is a small [Tauri](https://tauri.app) app on the system WebKit: menu bar, notifications, Dock badge, `cipi://` links, native dialogs. It never sees an API token.
- **cipid**, a Go service, does the rest: it talks to the Cipi API of your servers, runs the local environment, Git and the connectors, and answers on a Unix socket only your user can open (`~/.cipi/local/cipid.sock`). It runs as a LaunchAgent, so your `.test` sites keep answering when the window is closed.
- **Tokens** live in the macOS Keychain. Each server is a profile of cipi-cli of the same name: `cipi-cli` in a terminal reaches the same servers, and `cipi-cli local …` the same local environment.
- **The local environment** is installed on demand, piece by piece: PHP 8.1–8.6, MariaDB, MySQL, PostgreSQL, Valkey, nginx and Node, built for Apple silicon by the [Runtimes workflow](runtimes/README.md) and checked against their SHA-256. `.test` resolves through `/etc/resolver/test`, HTTPS comes from a local certificate authority that can only sign `.test` names, and databases live on a case-sensitive volume, as on Linux. It is set up once: an administrator password for the resolver, and a confirmation in a dialog of macOS for the trust of the certificate authority.
- **A site bound to an app** is the working copy of that app: `cipi.yml` sets its PHP, its `.env` is checked against `env.required`, and the Git page shows which server serves which of its branches.

## Updates

Cipi checks for a new version at launch and every six hours, or when you choose *Cipi → Check for Updates…*. A new version shows a bar with what is new in it. **Nothing is downloaded until you choose *Install and restart* and confirm**; the update is signed, and its signature is checked against a key built into the app before it replaces it. Then Cipi restarts, and cipid with it. Automatic checks can be turned off in *Settings → Updates*.

What changes in each version: [CHANGELOG.md](CHANGELOG.md).

## Install

1. Download the `.dmg` of the [latest release](https://github.com/cipi-sh/desktop/releases/latest) and drag **Cipi** to Applications.
2. Open it. Coming from Cipi for Mac 1.x? Your connections move by themselves: macOS asks once to let Cipi read "Cipi Safe Storage", the key the old version encrypted tokens with.
3. For the local environment: **Local → Set up** (an administrator password, then macOS asks you to confirm the trust of Cipi's certificate authority), then install the PHP versions and services you need.
4. For the terminal: **Cipi → Install Command Line Tool** links `cipi-cli` into `/usr/local/bin`.

**Requirements**: macOS 13 or later on **Apple silicon** (Intel Macs are not supported). On every server, the **Cipi API** (`cipi api`); older servers work, and each section a server cannot answer says what it needs. Integrations run the connectors with PHP: the local environment's, or one on your `PATH`.

### Connecting a server

1. Enable the API on the server: `cipi api`
2. Create a token: `cipi api token create --name=desktop --full-access`, or the explicit ability list shown under **Connections**.
3. In the app: **Connections → Add server** (⇧⌘N), with a name, the API URL and the token. The connection is tested right away.

### Keyboard

⌘1–⌘7 Dashboard, Apps, Databases, Server, Connections, Local, Git · ⌘N new app · ⇧⌘N add server · ⇧⌘O link a local site · ⌘R refresh · ⌘F search · ⌘[ ⌘] back and forward · ⇧⌘L appearance · ⌘, settings.

## Development

Needs Node 20+, Go 1.24+, Rust (stable) and, for Integrations, PHP 8.2+ with Composer.

```bash
npm install
npm run dev          # tauri dev: builds cipid and cipi-cli, opens the app
npm run check        # syntax-check every source file
npm test             # interface tests (node:test) and go test ./... in daemon/
```

| | |
|---|---|
| `src-tauri/` | the Tauri v2 shell (Rust): window, menu bar, deep links, notifications, updates (`updater.rs`) |
| `daemon/` | **cipid** (Go): API client, connections, local environment, Git manager, connectors host |
| `src/renderer/` | the interface: cipi/gui's theme, a tiny component layer, one ES module per page — no build step |
| `runtimes/` | how the local environment's binaries are built for the Mac, and their manifest |
| `scripts/` | builds of the binaries and connectors; `update-manifest.mjs` writes what the updater reads |

### Try the interface without a Cipi server

The interface also runs in a browser, served by `cipid --preview`, against the demo API of cipi/gui (three fictional servers with apps, databases, deploy logs, jobs…):

```bash
git clone https://github.com/cipi-sh/gui ../gui
php -S 127.0.0.1:8787 ../gui/dev/demo/api/index.php &
npm run preview:demo   # http://127.0.0.1:5199
```

`CIPI_PREVIEW_UPDATE=2.1.0 npm run preview:demo` makes the preview announce a new version, to see the update bar.

## Releasing

Write the version's section in [CHANGELOG.md](CHANGELOG.md), then `npm version <x.y.z> && git push --follow-tags`: GitHub Actions builds the app for Apple silicon, signs and notarizes it, signs the update, and drafts a release with the `.dmg`, the update archive and `latest.json`. Publishing the draft offers the update to every installed app. The certificate, the notarization credentials and the update key are set up once: **[docs/SIGNING.md](docs/SIGNING.md)**.

## License

MIT. The theme and the logic ported from [cipi/gui](https://github.com/cipi-sh/gui) are MIT as well.
