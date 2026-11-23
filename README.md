<p align="center">
  <a href="https://cipi.sh">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://cipi.sh/brand/cipi-logo-dark.svg">
      <img src="https://cipi.sh/brand/cipi-logo.svg" alt="Cipi" height="56">
    </picture>
  </a>
</p>

# Cipi for Mac

A native macOS app to manage one or many [Cipi](https://cipi.sh) servers through the [Cipi REST API](https://github.com/cipi-sh/api) — the desktop sibling of [cipi/gui](https://github.com/cipi-sh/gui). Same features, same look, no panel to host: it runs on your Mac and talks to each server's API directly.

<img alt="Dashboard with three connected servers" src="docs/screenshots/dashboard.webp">

Cipi stays CLI-first. The app is a thin client of the API: everything it does can still be done with `cipi` over SSH, it keeps nothing about your servers besides an API token per server — encrypted with a key in your **macOS Keychain** — and removing it leaves every server untouched.

## What you can do

Everything [cipi/gui](https://github.com/cipi-sh/gui#what-you-can-do) does for a single operator:

| | |
|---|---|
| **Dashboard** | Live status of every server at once: CPU, memory, disk, apps, services, Cipi version. |
| **Apps** | Laravel (FPM or Octane), Node (SPA, static, SSR with Next, Nuxt, SvelteKit, Astro, Remix, Vite) and custom PHP apps of every server in one list, with server and type filters, search, last deploy, deploy / suspend / delete from the row. Create apps with the type picker, Node presets, asset build, environment label. |
| **App** | Overview and configuration (domain, repository, branch, environment, PHP or Node version), HTTP healthcheck, Meilisearch · Domains & SSL, www ↔ apex · Routing (whole-app and path redirects, prefix proxies) · Deploy (deploy, rollback, unlock, webhook, hash-chained audit with durations and per-deploy log, the Deployer pipeline, a live banner for deploys started anywhere — a Git push included) · cipi.yml plan, apply, auto-apply · `.env` editor · Composer `auth.json` · Artisan and whitelisted commands with editable one-click lists · HTTP basic auth · Logs with live mode. |
| **Databases** | MariaDB and PostgreSQL of every server: create (optionally for an app), back up, restore from a file on the server **or a dump on your Mac** (uploaded in chunks, with progress), rotate passwords, link to apps. |
| **Server** | Overview, disk usage per app and per database, PHP versions, Node runtimes, backups (profile matrix, run, verify, edit), database engines, services, healthchecks, monitor, email notifications, SSH keys, Meilisearch, packages, Cloudflare Zero Trust, API IP whitelist. |
| **Jobs** | Every async job in an overlay with live status and CLI output; one-time credentials shown once. Send it to the background and keep working: a **macOS notification** says when it ends, the **Dock badge** counts the jobs still running, the Activity menu reopens any of them. |

What is different from the web panel, on purpose: no accounts, roles, 2FA, SSO or invites (it is your Mac), and the IP whitelist is not edited by itself on a connection test (a laptop changes address — the app tells you which address it calls from instead).

<table>
<tr><td><img alt="Apps of every server" src="docs/screenshots/apps.webp"></td><td><img alt="Deploy tab, light appearance" src="docs/screenshots/app-deploy-light.webp"></td></tr>
<tr><td><img alt="A deploy job" src="docs/screenshots/job-deploy.webp"></td><td><img alt="Disk usage of a server" src="docs/screenshots/server-disk.webp"></td></tr>
</table>

### On the Mac

- Window with an inset title bar, light / dark / automatic appearance (⇧⌘L).
- Menu bar with shortcuts: ⌘1–⌘5 for Dashboard, Apps, Databases, Server, Connections · ⌘N new app · ⇧⌘N add server · ⌘R refresh · ⌘F search · ⌘[ / ⌘] back and forward · ⌘, settings.
- Native confirmation sheets and Open panel, `cipi://` links (`cipi://apps`, `cipi://servers/2?tab=disk`).
- Import / export of connections (names and URLs — never the tokens).

## Requirements

- macOS 12 or later, Apple silicon or Intel
- On every server: **Cipi API** (`cipi api`), ideally API **1.39+** / Cipi 5.9.0+. Older servers work: each section a server cannot answer says what it needs.

## Connecting a server

1. Enable the API on the server: `cipi api`
2. Create a token: `cipi api token create --name=desktop --full-access` (API 1.39+), or the explicit ability list shown under **Connections**.
3. In the app: **Connections → Add server** (⇧⌘N), with a name, the API URL (`https://vps.example.com`) and the token. The connection is tested right away.

## Development

No build step and no runtime dependency: the main process is plain Node, the interface plain ES modules.

```bash
npm install          # Electron and electron-builder
npm start            # run the app
npm run dev          # … with DevTools in the View menu
npm run check        # syntax-check every source file
npm test             # unit tests (node:test, no dependencies)
```

### Try it without a Cipi server

The interface also runs in a browser, against the demo API of cipi/gui (three fictional servers with apps, databases, deploy logs, jobs…):

```bash
git clone https://github.com/cipi-sh/gui ../gui
php -S 127.0.0.1:8787 ../gui/dev/demo/api/index.php &
npm run preview:demo   # http://127.0.0.1:5199
```

`dev/preview-server.mjs` serves `src/renderer` and answers every IPC channel over HTTP with the very same `Service` the Electron main process uses.

### Layout

```
src/main/main.js        window, app:// protocol, IPC, notifications, Dock badge
src/main/menu.js        the macOS menu bar
src/main/cipi-api.js    the REST API client (port of cipi/gui's CipiApiClient)
src/main/service.js     connections, API calls, settings, chunked dump uploads
src/main/store.js       JSON store; tokens encrypted with safeStorage (Keychain)
src/preload.js          the only bridge to the interface (tokens never cross it)
src/renderer/           the interface: cipi/gui's theme, a tiny component layer, one module per page
build/                  icon and hardened-runtime entitlements
```

## Building, signing and notarizing

```bash
npm run dist           # universal .dmg + .zip, signed with your Developer ID and notarized
npm run dist:unsigned  # local testing only
```

Set up once with your Apple Developer account — certificate, notarization credentials, GitHub Actions secrets for tagged releases: **[docs/SIGNING.md](docs/SIGNING.md)**.

## License

MIT. The theme and the logic ported from [cipi/gui](https://github.com/cipi-sh/gui) are MIT as well.
