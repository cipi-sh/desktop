<p align="center">
  <a href="https://cipi.sh">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://cipi.sh/brand/cipi-logo-dark.svg">
      <img src="https://cipi.sh/brand/cipi-logo.svg" alt="Cipi" height="56">
    </picture>
  </a>
</p>

# Cipi for Mac

A native macOS app for [Cipi](https://cipi.sh): manage one or many Cipi servers through the [Cipi REST API](https://github.com/cipi-sh/api), develop locally on `.test` with the same stack your servers run, follow each branch from your Mac to production, and drive the infrastructure around it (Cloudflare, Hackly…) — the desktop sibling of [cipi/gui](https://github.com/cipi-sh/gui).

<img alt="Dashboard with three connected servers" src="docs/screenshots/dashboard.webp">

Cipi stays CLI-first. Against your servers the app is a thin client of the API: everything it does can still be done with `cipi` over SSH, it keeps nothing about a server besides an API token — in your **macOS Keychain**, shared with [cipi-cli](https://github.com/cipi-sh/cli) — and removing it leaves every server untouched.

## What you can do

### Servers (the Cipi API)

Everything [cipi/gui](https://github.com/cipi-sh/gui#what-you-can-do) does for a single operator:

| | |
|---|---|
| **Dashboard** | Live status of every server at once: CPU, memory, disk, apps, services, Cipi version. |
| **Apps** | Laravel (FPM or Octane), **Laravel Rust**, **Laravel Go**, **Symfony**, **WordPress** (classic or Bedrock), Node (SPA, static, SSR with Next, Nuxt, SvelteKit, Astro, Remix, Vite) and custom PHP apps of every server in one list — with each branch **preview** under the app it comes from — server and type filters, search, last deploy, deploy / suspend / delete from the row. Create apps with the type picker and the options of each type. |
| **App** | Overview and configuration, HTTP healthcheck, Meilisearch · Domains & SSL, www ↔ apex · Routing · Deploy (deploy, rollback, unlock, webhook, hash-chained audit, the Deployer pipeline, a live banner for deploys started anywhere) · **Previews** of a branch (own address, database and certificate; keep or delete) · cipi.yml plan, apply, auto-apply · `.env` editor for every type deployed in releases · Composer `auth.json` · Artisan and whitelisted commands · HTTP basic auth · Logs with live mode. |
| **Databases** | MariaDB and PostgreSQL of every server: create, back up, restore from a file on the server **or a dump on your Mac** (uploaded in chunks), rotate passwords, link to apps. |
| **Server** | Overview, **Domain** (the wildcard record under which Cipi answers every app's Git webhook and makes previews), disk usage, PHP versions, Node runtimes, backups, database engines, services, healthchecks, monitor, email notifications, SSH keys, Meilisearch, packages, Cloudflare Zero Trust, API IP whitelist. |
| **Jobs** | Every async job in an overlay with live status and CLI output. Send it to the background and keep working: a **macOS notification** says when it ends, the **Dock badge** counts the jobs still running. |

### This Mac

| | |
|---|---|
| **Local** | A local environment in place of Herd or Valet, built to match a Cipi server 1:1: PHP 8.1–8.6 (per site, from the pin, `cipi.yml`, `.php-version` or the default), **MariaDB 11.4** compiled for the Mac, MySQL 8.4, PostgreSQL 16, Valkey, nginx mainline, Node 22. Sites on `https://<name>.test` (parked folders or linked ones) with a local certificate authority that can only sign `.test` names, a mail catcher (SMTP on `127.0.0.1:2525`, an inbox per `MAIL_USERNAME`), `dump()` / `dd()` collected in the app, error and service logs, Xdebug on demand (the `XDEBUG_SESSION` cookie routes to a pool that has it). Databases live on a case-sensitive volume, as on Linux. A site linked to a Cipi app shows it and deploys it. |
| **Git** | A Git manager in place of GitHub Desktop: your repositories next to **what each Cipi server runs** of them — every app and preview built from the same origin, the commit it serves, how far your branch is ahead or behind. Fetch, pull (rebase), push, branch, checkout, stage, commit, stash, merge, promote a branch to the one a server deploys, open a preview. With guards: `.env` and files that look like secrets are never staged, no force push, a production branch is never deleted. |
| **Integrations** | The connectors of [cipi/connectors](https://github.com/cipi-sh/gui/tree/main/packages/connectors) — Cloudflare, Hackly and the others of cipi/gui — with their accounts and credentials in the Keychain; each connected provider gets its own page under **Infrastructure**. |

### On the Mac

- Window with an inset title bar, light / dark / automatic appearance (⇧⌘L), a menu bar and `cipi://` links (`cipi://apps`, `cipi://servers/2?tab=disk`).
- ⌘1–⌘7 for Dashboard, Apps, Databases, Server, Connections, Local, Git · ⌘N new app · ⇧⌘N add server · ⇧⌘O link a local site · ⌘R refresh · ⌘[ / ⌘] back and forward · ⌘, settings.
- **cipi-cli** comes with the app: *Cipi → Install Command Line Tool* links it into `/usr/local/bin`. Its profiles are your connections (same Keychain items), and `cipi local …` talks to the local environment.
- Import / export of connections (names and URLs — never the tokens).

## Requirements

- macOS 13 or later on **Apple silicon** (Intel Macs are not supported)
- On every server: **Cipi API** (`cipi api`). Older servers work: each section a server cannot answer says what it needs.
- Integrations run the connectors with PHP: the local environment's, or one on your `PATH`.

## Connecting a server

1. Enable the API on the server: `cipi api`
2. Create a token: `cipi api token create --name=desktop --full-access`, or the explicit ability list shown under **Connections**.
3. In the app: **Connections → Add server** (⇧⌘N), with a name, the API URL and the token. The connection is tested right away.

## How it is made

- **`src-tauri/`** — the Tauri v2 shell (Rust): window, menu bar, deep links, notifications, Dock badge, native dialogs. It answers the platform channels and passes everything else to cipid.
- **`daemon/`** — **cipid** (Go): API client, connections, local environment, Git manager and connectors host. It serves HTTP on a Unix socket (`~/.cipi/local/cipid.sock`, 0600) and runs as a LaunchAgent, so sites keep answering when the window is closed. Tokens never reach the page.
- **`src/renderer/`** — the interface: cipi/gui's theme, a tiny component layer, one ES module per page; no build step.
- **`runtimes/`** — how PHP, MariaDB, MySQL, PostgreSQL, Valkey, nginx and Node are built for the Mac, and the manifest the app installs them from (SHA-256 checked). See [runtimes/README.md](runtimes/README.md).

## Development

Needs Node 20+, Go 1.24+, Rust (stable) and, for Integrations, PHP 8.2+ with Composer.

```bash
npm install
npm run dev          # tauri dev: builds cipid and cipi-cli, opens the app
npm run check        # syntax-check every source file
npm test             # interface tests (node:test) and go test ./... in daemon/
```

### Try the interface without a Cipi server

The interface also runs in a browser, served by `cipid --preview`, against the demo API of cipi/gui (three fictional servers with apps, databases, deploy logs, jobs…):

```bash
git clone https://github.com/cipi-sh/gui ../gui
php -S 127.0.0.1:8787 ../gui/dev/demo/api/index.php &
npm run preview:demo   # http://127.0.0.1:5199
```

## Building, signing and notarizing

```bash
npm run dist           # Apple silicon .app and .dmg, signed with your Developer ID and notarized
npm run dist:unsigned  # local testing only
```

Set up once with your Apple Developer account — certificate, notarization credentials, GitHub Actions secrets for tagged releases: **[docs/SIGNING.md](docs/SIGNING.md)**. The runtimes of the local environment are built and published separately by the **Runtimes** workflow (Actions → Runtimes → Run).

## License

MIT. The theme and the logic ported from [cipi/gui](https://github.com/cipi-sh/gui) are MIT as well.
