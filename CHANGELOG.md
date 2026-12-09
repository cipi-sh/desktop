# Changelog

What changes in each version of Cipi for Mac. The section of a version is also
the release notes of its GitHub release and what the app shows when it offers
the update. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- **Local → Set up** no longer stops at "SecTrustSettingsSetTrustSettings:
  The authorization was denied since no user interaction was possible": the
  certificate authority is trusted for your user, and macOS asks you to
  confirm it in its own dialog. A setup run again picks up where it stopped.

## [2.0.0] — 2026-12-08

Cipi for Mac becomes the place where an app lives its whole life: written on
`.test` with the stack of the server it will run on, followed branch by branch
to the servers, and run there. The app is rebuilt on **Tauri** with a Go
service, **cipid**, and updates itself — always asking first.

### Added

- **Local**: a local environment in place of Herd or Valet, matched to a Cipi
  server. Sites on `https://<name>.test` from parked folders or linked ones;
  PHP 8.1–8.6 per site, from the pin, `cipi.yml`, `.php-version` or the
  default; **MariaDB 11.4** compiled for the Mac, MySQL 8.4, PostgreSQL 16,
  Valkey and nginx mainline, installed on demand and checked against their
  SHA-256; databases on a case-sensitive volume, as on Linux.
  - A local certificate authority that can only sign `.test` names.
  - A mail catcher (SMTP on `127.0.0.1:2525`, an inbox per `MAIL_USERNAME`),
    `dump()` and `dd()` collected in the app, error and service logs.
  - Xdebug on demand: the `XDEBUG_SESSION` cookie sends a request to a PHP
    pool that has it.
  - `.env` checked against `env.required` of `cipi.yml`.
  - **A site bound to a Cipi app**: it links to the app and deploys it with
    one click.
- **Git**: a Git manager in place of GitHub Desktop. Each repository next to
  what every Cipi server runs of it — the apps and previews built from the same
  origin, the commit each one serves, how far a branch is ahead or behind.
  Fetch, pull with rebase, push, branch, checkout, stage, commit, stash,
  merge, promote a branch to the one a server deploys, open a preview. `.env`
  and files that look like secrets are never staged, there is no force push,
  and a production branch is never deleted.
- **Integrations**: the connectors of cipi/gui — Cloudflare, Hackly and the
  others — with their credentials in the Keychain; each connected provider has
  its page under **Infrastructure**.
- **New types of app**: WordPress (classic or Bedrock), Symfony (Messenger
  worker, scheduler), Laravel Rust and Laravel Go, each created with the
  options it takes; public repositories, read over https.
- **Previews of a branch**: listed under the app they come from, created,
  kept and deleted from the app's Previews tab.
- **Server → Domain**: the wildcard record under which Cipi answers every
  app's Git webhook and makes previews.
- The `.env` editor for every type of app deployed in releases.
- **Updates**: Cipi checks for a new version at launch and every six hours
  (Settings → Updates turns that off, *Check for Updates…* in the Cipi menu
  asks at any time). A new version shows a bar with what is new in it; nothing
  is downloaded until you choose *Install and restart* and confirm. The update
  is signed, and its signature is checked before it is installed.
- **cipi-cli inside the app**: *Cipi → Install Command Line Tool* links it into
  `/usr/local/bin`. Its profiles are your connections, and `cipi local …`
  drives the local environment.
- ⌘6 Local, ⌘7 Git, ⇧⌘O link a local site.

### Changed

- **Tauri v2 and cipid** in place of Electron: a smaller app on the system
  WebKit. cipid runs as a LaunchAgent, so local sites keep answering when the
  window is closed; it is restarted with the app when the app is updated.
- **API tokens in the macOS Keychain, shared with cipi-cli**: each server is
  a cipi-cli profile of the same name. The tokens of 1.x are moved at the first
  launch — macOS asks once to read "Cipi Safe Storage".
- The About section of Settings shows the shell and the version of cipid.

### Removed

- Intel Macs: Cipi for Mac 2 runs on Apple silicon, macOS 13 or later.

## [1.0.0] — 2026-11-23

The first version: cipi/gui as a Mac app for one operator, on Electron.

### Added

- Dashboard with the live status of every connected server.
- Apps of every server in one list — Laravel (FPM or Octane), Node (SPA,
  static, SSR) and custom PHP — with deploy, suspend and delete from the row,
  and the create form with Node presets, asset build and environment label.
- The app's page: configuration, healthcheck, Meilisearch, domains and SSL,
  routing, deploy with rollback, audit and live log, cipi.yml, `.env`,
  Composer `auth.json`, Artisan and whitelisted commands, basic auth, logs.
- Databases of every server: create, back up, restore (from a dump on the Mac,
  uploaded in chunks), rotate passwords, link to apps.
- The server's page: disk, PHP, Node, backups, engines, services, healthchecks,
  monitor, email, SSH keys, search, packages, Zero Trust, API IP whitelist.
- Jobs in an overlay with live output; macOS notifications and a Dock badge
  for jobs that end in the background.
- Tokens encrypted with a key in the macOS Keychain; import and export of
  connections without the tokens.

[Unreleased]: https://github.com/cipi-sh/desktop/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/cipi-sh/desktop/releases/tag/v2.0.0
