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
  <a href="https://desktop.cipi.sh/tour/">Product tour</a> ·
  <a href="https://desktop.cipi.sh/">Site</a> ·
  <a href="docs/README.md">Guides</a> ·
  <a href="CHANGELOG.md">What's new</a> ·
  <a href="https://cipi.sh/docs/desktop-overview">Documentation</a>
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

- **[Local](docs/guide/desktop-app.md)**: every project in a folder at `https://<name>.test`, each with its own PHP and Node. MySQL, MariaDB, PostgreSQL, Redis, MongoDB, Meilisearch and S3 storage, without Docker. Mail capture, Xdebug, insights on slow and repeated queries, public links and phones on your network. The [packages of the Cipi suites](docs/guide/suite.md), such as Larapilot and Partitura, go into a site with a click.
- **[The page of a site](docs/guide/site-page.md)**: a wizard that gets it running (packages, database, HTTPS, mail, queue, scheduled tasks), an editor with terminals, its `.env`, and Claude Code, Codex or Cursor beside it with the subscription you have. It says what is online and what is not, deploys, and brings the online database here with the people in it made up.
- **[Brief](docs/guide/brief.md)**, **[Tasks](docs/guide/tasks.md)** and **[Docs](docs/guide/docs.md)**: what a project should become, the work to get there, and how it works, in plain files beside the code. You write them, or the assistant does, and every assistant reads them. They work together with Larapilot and Partitura, or on their own.
- **[AI Agent](docs/guide/ai-agent.md)**: one assistant over all your projects, which can also run Cipi.
- **[Models on your computer](docs/guide/local-models.md)**: Cipi looks at how powerful it is, proposes a coding model it can run, and gets it. Claude Code and Codex work with it for free, offline, and without sending your code anywhere.
- **[MCP servers](docs/guide/mcp-servers.md)**: your error tracker, a browser, a script of yours. Add them once, for every project or for one, and Claude Code, Codex and Cursor all have them.
- **[Servers](docs/guide/servers.md)**: what [cipi/gui](https://github.com/cipi-sh/gui) does, without a panel to host. Apps, deploys with their live output, domains and certificates, `.env`, databases, backups, and the server itself, through the [Cipi API](https://github.com/cipi-sh/api).
- **[SSH](docs/guide/ssh.md)**, **[Databases](docs/guide/databases.md)** and **[Passwords](docs/guide/vault.md)**: a terminal with SFTP, a client for SQL and Redis that can go through SSH, and your passwords with their one-time codes, which an [extension](docs/guide/passwords-in-browsers.md) fills in for you in the browser. All in projects, encrypted on your computer.
- **[API](docs/guide/api.md)**: requests, collections, environments and checks. It finds the APIs of your sites by itself, and reads and writes OpenAPI and Postman.
- **[Security](docs/guide/security.md)**: every site looked at all the time, with [Checkpoint](https://checkpoint.web.ap.it) and more: packages, secrets, settings, code, and what it shows from outside. Each problem says how to solve it.
- **[Images](docs/guide/images.md)**: remove a background, correct, crop, convert, and make the heavy pictures of a site lighter, without sending them anywhere.
- **[Git](docs/guide/git.md)**: your repositories, and which server runs which branch.
- **[Toolbox](docs/guide/toolbox.md)**: what is wrong with a page or a project and how to fix it, DNS and mail records, certificates, ports, and the converters and generators of every day.

Cipi stays CLI-first. All of Local is in the [`cipi-local`](docs/cli/README.md) command, and what the app does on a server you can still do with `cipi` over SSH. Removing the app leaves your projects and servers as they are.

## Install

| | |
|---|---|
| **macOS** 13 or later, Apple silicon | the `.dmg` of the [latest release](https://github.com/cipi-sh/desktop/releases/latest) |
| **Debian, Ubuntu** | the `.deb`, x86-64 or arm64 |
| **Fedora** | the `.rpm`, x86-64 or arm64 |
| **Arch** | the `.pkg.tar.zst`, x86-64 |
| **Without a screen** | `curl -fsSL https://raw.githubusercontent.com/cipi-sh/desktop/main/scripts/install.sh \| sh` |

**This Mac ran Herd, Yerd, Flock or Valet?** [Clean it first](https://cipi.sh/docs/desktop-clean-mac): two of them cannot share ports 80 and 443 and the `.test` domain.

Open it, and it asks what you came for. [Getting started](docs/guide/getting-started.md) has the rest, and [Coming from Cipi for Mac 2](docs/guide/upgrading-from-cipi-2.md) says what moves by itself.

## What stays on your computer

- **No account and no telemetry.** Cipi talks to your servers, to the providers you connect, and to GitHub for updates and downloads. A tool of the Toolbox that asks another service names it.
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

## Sign the app with your own certificate

macOS opens an app from the internet without complaint only if a developer Apple knows has signed it, and Apple has checked it (*notarized* it). You need a paid [Apple Developer Program](https://developer.apple.com/programs/) membership, as its **Account Holder**, and a Mac with Apple silicon to build here.

### 1. Get this Mac ready, once

```bash
scripts/signing.sh
```

It goes through it with you: it looks for the certificate and opens the pages where you make one, saves the login Apple checks the app with, and tries a signature. If macOS asks whether `codesign` may use the key, choose **Always Allow**. Run it again whenever you like: what is done stays done, and `--check` only says what is missing.

Then keep a copy of the certificate: Keychain Access → My Certificates → export **Developer ID Application**, with its key, as a `.p12`. Opening that file, and running the script again, is also how another Mac becomes able to sign.

> [!IMPORTANT]
> **An older certificate stops working on 1 February 2027.** That day the authority that issued Apple's first Developer ID certificates [expires](https://developer.apple.com/news/?id=w4atic4c). The script says if yours is one of those: make another, choosing **G2 Sub-CA**, and the scripts use that one. Apps you have already signed and notarized keep working. **Do not revoke** the old one.

<details>
<summary>The same, by hand</summary>

**The certificate** is the one called *Developer ID Application*. *Apple Development*, *Apple Distribution* and *Developer ID Installer* are for other things.

1. In **Keychain Access**, choose Certificate Assistant → *Request a Certificate From a Certificate Authority…*, write your email, choose **Saved to disk**. This also makes the private key, which stays in this Mac's keychain.
2. On the [certificates page](https://developer.apple.com/account/resources/certificates/add) choose **Developer ID Application**, then **G2 Sub-CA**, and upload that file.
3. Download the certificate and double-click it.

This must show it, with your name and the ten characters of your **Team ID**:

```bash
security find-identity -v -p codesigning
```

```
1) 0123ABCD… "Developer ID Application: Your Name (AB12CD34EF)"
```

**The login** takes an app-specific password, not the one of your Apple Account: make it on [account.apple.com](https://account.apple.com) → Sign-In and Security → App-Specific Passwords. This asks for it, and keeps it in the keychain:

```bash
xcrun notarytool store-credentials cipi-notary --apple-id "you@example.com" --team-id AB12CD34EF
```

A login you saved for another app of the same team works too: `export CIPI_NOTARY_PROFILE=its-name`. So does [an App Store Connect API key](docs/SIGNING.md#building-a-signed-app-on-your-mac).

</details>

### 2. Build

With [Rust and Node](CONTRIBUTING.md) installed, and PHP 8.3 or newer with Composer for the providers:

```bash
scripts/build-mac.sh
```

It builds the app and its helpers, signs each of them, has Apple check the app and then the `.dmg`, attaches the answers, and asks macOS whether it would open them. Apple usually takes minutes; the first time an account does it, it can take hours. At the end it prints where the two files are: the `.dmg` is the one to give out.

To try something on this Mac only, `SKIP_NOTARIZE=1 scripts/build-mac.sh` signs without waiting for Apple.

The real test is another Mac: download the `.dmg` with a browser, and open the app with a double click.

### 3. Publish it from your Mac

`scripts/release-mac.sh` does step 2, then leaves a **draft** release on GitHub with the `.dmg` and the files that installed copies update from.

It also uses the [GitHub command line](https://cli.github.com), with `gh auth login` done once, and minisign:

```bash
brew install gh minisign
```

**Once, the key that signs updates.** It has nothing to do with Apple: an installed copy takes no update signed with another. If the repository has one already, from Cipi 2 for example, keep it: put it in `~/.tauri/cipi-updater.key` and skip these commands.

```bash
(cd apps/desktop && npm ci && npx tauri signer generate -w ~/.tauri/cipi-updater.key)
```

```bash
gh variable set TAURI_UPDATER_PUBKEY --repo cipi-sh/desktop < ~/.tauri/cipi-updater.key.pub
```

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY --repo cipi-sh/desktop < ~/.tauri/cipi-updater.key
```

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo cipi-sh/desktop
```

The last one asks for the password you gave the key. Skip it if you gave none. Keep a copy of the key and of its password somewhere safe.

**For each version**, on `main`: write what is new in `CHANGELOG.md` under `## [3.0.0] - unreleased`, commit it, then set the version and its date. This pushes to `main`:

```bash
scripts/release.sh --version 3.0.0 --no-tag
```

See if anything is missing. This builds nothing:

```bash
scripts/release-mac.sh --check
```

Then build it, and leave the draft:

```bash
scripts/release-mac.sh
```

GitHub builds the Linux packages from the same commit, and adds them to the draft. It takes no certificate, only the key that signs updates:

```bash
gh workflow run release.yml --repo cipi-sh/desktop -f version=3.0.0
```

Wait for it to end: a version published before that stays without them. Download the `.dmg` from the draft and try it, better on another Mac. Publishing it offers it to everyone:

```bash
gh release edit v3.0.0 --repo cipi-sh/desktop --draft=false
```

> [!NOTE]
> A Mac without the app, where only `cipi-local` is installed, hears of the version but finds nothing to install. Once people use that, release from GitHub.

### 4. Or let GitHub do it all

[`release.yml`](.github/workflows/release.yml) builds and signs everything once the repository has your certificate. In Keychain Access → My Certificates, export **Developer ID Application** as a `.p12` with a password, then:

```bash
base64 -i DeveloperID.p12 | gh secret set MAC_CERTIFICATE_P12
```

```bash
gh secret set MAC_CERTIFICATE_PASSWORD
```

```bash
gh secret set MAC_SIGNING_IDENTITY
```

The same goes for `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`. Each command asks for its value. Then delete the `.p12`, or keep it with your passwords: whoever has it and its password can sign as you.

It needs the key that signs updates too, as in step 3. Then `scripts/release.sh --version 3.0.0`, without `--no-tag`, starts it: [docs/SIGNING.md](docs/SIGNING.md) has the rest.

### If it does not work

| It says | Why |
|---|---|
| `no Developer ID Application certificate in the keychain` | Or it is there without its private key. Make it on this Mac, or bring the `.p12` over from the Mac that made it |
| `ambiguous (matches …)` | You signed by hand, and two certificates have the same name. The scripts choose the newer; by hand, give `codesign` the 40-character code of `security find-identity -v -p codesigning` |
| `unable to build chain to self-signed root` | Apple's intermediate certificate is missing: install *Developer ID - G2* from [Apple PKI](https://www.apple.com/certificateauthority/) |
| `errSecInternalComponent` | The keychain is locked, usually over SSH: `security unlock-keychain`. Or macOS asked for the key and the answer was no: choose **Always Allow** |
| `HTTP status code: 401` | Apple refused the login: use an app-specific password. A new password of your Apple Account cancels those you had: make another, and run `scripts/signing.sh` |
| `HTTP status code: 403` | Apple has new terms for you to accept: sign in to [developer.apple.com](https://developer.apple.com/account) |
| `Apple says Invalid` | Apple found something, and what follows says what |
| `source=Unnotarized Developer ID` | Signed, not notarized: `SKIP_NOTARIZE` was set |

## Credits and licence

The local environment is based on [Yerd](https://github.com/forjedio/yerd) by [Forjed](https://github.com/forjedio), used under the MIT licence, and installs the builds of PHP, its extensions and the services that Forjed publishes. Thank you.

Cipi for desktop is [MIT licensed](LICENSE). [Third-party notices](THIRD-PARTY-NOTICES.md).
