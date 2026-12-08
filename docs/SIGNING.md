# Signing, notarizing and releasing

Cipi for Mac is distributed outside the Mac App Store, as a **Developer ID**
app for **Apple silicon**: signed with your Developer ID Application
certificate, run under the hardened runtime, and notarized by Apple so
Gatekeeper opens it without a warning. `tauri build` does all three — the app,
`cipid` and `cipi-cli` inside it — once the credentials below are in place.

## 1. What you need from your Apple Developer account

| | Where |
|---|---|
| **Developer ID Application** certificate | developer.apple.com → Certificates → **+** → *Developer ID Application*. Create it from a CSR made in Keychain Access (*Certificate Assistant → Request a Certificate From a Certificate Authority*), download the `.cer` and double-click it: it lands in your login keychain with its private key. |
| **Team ID** | developer.apple.com → Membership details (10 characters, e.g. `AB12CD34EF`). |
| Credentials for **notarization** — one of the two: | |
| ・ an **App Store Connect API key** (recommended) | appstoreconnect.apple.com → Users and Access → Integrations → App Store Connect API → **+** with the *Developer* role. Download the `AuthKey_XXXXXXXXXX.p8` (only once), note the **Key ID** and the **Issuer ID**. |
| ・ or an **app-specific password** | account.apple.com → Sign-In and Security → App-Specific Passwords, used with your Apple ID email. |

Check the certificate is there:

```bash
security find-identity -v -p codesigning
# 1) 0123ABCD… "Developer ID Application: Your Name (AB12CD34EF)"
```

## 2. Build a signed, notarized release on your Mac

You need Node 20+, Go 1.23+ and Rust (`rustup target add aarch64-apple-darwin` on an Apple silicon Mac is already the default).

```bash
npm install

export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (AB12CD34EF)"

# notarization with an API key …
export APPLE_API_KEY="XXXXXXXXXX"                                   # the Key ID
export APPLE_API_ISSUER="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
export APPLE_API_KEY_PATH="$HOME/.private_keys/AuthKey_XXXXXXXXXX.p8"

# … or with an app-specific password
# export APPLE_ID="you@example.com"
# export APPLE_PASSWORD="abcd-efgh-ijkl-mnop"
# export APPLE_TEAM_ID="AB12CD34EF"

npm run dist      # builds cipid and cipi-cli, then Cipi.app and the .dmg
```

The results are in `src-tauri/target/aarch64-apple-darwin/release/bundle/`
(`macos/Cipi.app`, `dmg/Cipi_2.0.0_aarch64.dmg`). Verify them:

```bash
APP=src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Cipi.app
codesign --verify --deep --strict --verbose=2 "$APP"
spctl --assess --type execute --verbose "$APP"
#  → accepted, source=Notarized Developer ID
```

`npm run dist:unsigned` skips signing and notarization — for local testing
only; Gatekeeper refuses that build on other Macs.

## 3. Release from GitHub Actions

`.github/workflows/release.yml` builds, signs, notarizes and attaches the .dmg
— with the signed update archive and `latest.json` (section 4) — to a
**draft** GitHub release when you push a tag:

```bash
# 1. In CHANGELOG.md: a "## [2.0.1] — 2027-01-10" section with what is new.
#    It becomes the release notes and what the app shows when it offers the update;
#    the workflow stops before building when it is missing.
npm version 2.0.1          # bumps package.json (the app, cipid and tauri.conf.json read it) and tags v2.0.1
git push --follow-tags
```

Nothing goes to the Mac App Store: the app is signed with Developer ID and
notarized — Apple's automated check, a few minutes, no review and no App Store
Connect record — so Gatekeeper opens it without a warning.

Repository secrets it reads (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `MAC_CERTIFICATE_P12` | The Developer ID Application certificate **with its private key**, exported from Keychain Access as `.p12`, then base64: `base64 -i DeveloperID.p12 \| pbcopy` |
| `MAC_CERTIFICATE_PASSWORD` | The password you gave the `.p12` export |
| `MAC_SIGNING_IDENTITY` | **New with Tauri**: the identity's name, `Developer ID Application: Your Name (AB12CD34EF)` |
| **Notarization** — the three of one method: | |
| ・ `APPLE_ID` | Your Apple ID email |
| ・ `APPLE_PASSWORD` | An **app-specific password** (account.apple.com → Sign-In and Security → App-Specific Passwords) |
| ・ `APPLE_TEAM_ID` | The Team ID, the 10 characters in brackets in `security find-identity` |
| ・ or `APPLE_API_KEY_P8` | The content of `AuthKey_XXXXXXXXXX.p8` (the whole text, BEGIN/END lines included) |
| ・ `APPLE_API_KEY_ID` | The key's ID |
| ・ `APPLE_API_ISSUER` | The Issuer ID |
| `TAURI_SIGNING_PRIVATE_KEY` | The private key of the update signatures (section 4) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password |

And one **variable** (same page, *Variables* tab): `TAURI_UPDATER_PUBKEY`, the
public key of section 4.

Review the draft release on GitHub and **publish** it: from that moment the
installed apps are offered the update.

## 4. Updates

Cipi updates itself with Tauri's updater, and never without asking: it reads
`https://github.com/cipi-sh/desktop/releases/latest/download/latest.json` at
launch and every six hours (Settings → Updates turns that off), shows a bar
with the notes of the new version, and downloads nothing until the person
chooses *Install and restart* and confirms. The archive is checked against a
public key compiled into the app before it replaces it; then the app restarts,
and cipid with it.

Update signatures have a key pair of their own — not the Developer ID
certificate. Make it once:

```bash
npx tauri signer generate -w ~/.tauri/cipi-updater.key
# asks for a password; writes the private key and cipi-updater.key.pub
```

- `TAURI_SIGNING_PRIVATE_KEY` secret: the content of `~/.tauri/cipi-updater.key`;
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.
- `TAURI_UPDATER_PUBKEY` variable: the content of `cipi-updater.key.pub` (or
  put it in `plugins.updater.pubkey` of `src-tauri/tauri.conf.json`).
- **Keep the private key safe and backed up.** Every installed app trusts only
  this key: losing it means the installed apps cannot be updated any more
  (people would have to download a new version by hand).

Builds without the key — `npm run dev`, `npm run dist:unsigned`, CI — say in
Settings → Updates that they do not update themselves.

What a release publishes for the updater:

| Asset | |
|---|---|
| `Cipi_<version>_aarch64.app.tar.gz` | the notarized app, compressed |
| `Cipi_<version>_aarch64.app.tar.gz.sig` | its signature |
| `latest.json` | version, notes (the CHANGELOG section), date, URL and signature — made by `scripts/update-manifest.mjs` |

Only a **published, non-prerelease** release is `latest`: a draft offers
nothing, and the `runtimes` release (a prerelease) never gets in the way.

## 5. What the app is allowed to do

`src-tauri/entitlements.plist` keeps the hardened runtime tight — Tauri uses
the system WebKit, so no JIT exception is needed:

- **network client**: the Cipi API of your servers, the providers of the
  connectors, runtime downloads;
- **network server**: cipid serves the local `.test` sites and the mail catcher;
- **user-selected files**: dumps and project folders picked in the Open panel.

The app is not sandboxed (a Developer ID app does not have to be). Its data is
in `~/Library/Application Support/Cipi/`; **API tokens are in your login
Keychain**, one item per server (service `sh.cipi.cli`), shared with cipi-cli.

cipid runs as a LaunchAgent (`~/Library/LaunchAgents/sh.cipi.cipid.plist`)
pointing at the copy inside the app, so the local environment keeps running
when the window is closed; macOS lists it under System Settings → General →
Login Items.

## 6. Moving from the Electron app (1.x)

The bundle identifier is still `sh.cipi.desktop` and the data folder is the
same. At its first launch cipid moves each API token the Electron app had
encrypted (`safeStorage`) into the Keychain item cipi-cli shares: macOS asks
once to let it read "Cipi Safe Storage". A token it cannot read is flagged on
its connection, to paste again. You can then delete the "Cipi Safe Storage"
item in Keychain Access.
