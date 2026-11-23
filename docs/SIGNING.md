# Signing, notarizing and releasing

Cipi for Mac is distributed outside the Mac App Store, as a **Developer ID**
app: signed with your Developer ID Application certificate, run under the
hardened runtime, and notarized by Apple so Gatekeeper opens it without a
warning. electron-builder does all three in one command once the credentials
below are in place.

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

```bash
npm install

# notarization with an API key …
export APPLE_API_KEY="$HOME/.private_keys/AuthKey_XXXXXXXXXX.p8"
export APPLE_API_KEY_ID="XXXXXXXXXX"
export APPLE_API_ISSUER="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

# … or with an app-specific password
# export APPLE_ID="you@example.com"
# export APPLE_APP_SPECIFIC_PASSWORD="abcd-efgh-ijkl-mnop"
# export APPLE_TEAM_ID="AB12CD34EF"

npm run dist            # universal (Apple silicon + Intel) .dmg and .zip in dist/
```

electron-builder finds the *Developer ID Application* identity in your login
keychain by itself. With more than one, pick it explicitly:

```bash
export CSC_NAME="Your Name (AB12CD34EF)"
```

Notarization takes a few minutes; the ticket is stapled to the app and the
.dmg. Verify the result:

```bash
codesign --verify --deep --strict --verbose=2 "dist/mac-universal/Cipi.app"
spctl --assess --type execute --verbose "dist/mac-universal/Cipi.app"
#  → accepted, source=Notarized Developer ID
xcrun stapler validate "dist/Cipi-1.0.0-universal.dmg"
```

`npm run dist:arm64` / `npm run dist:x64` build a single architecture (smaller
download). `npm run dist:unsigned` skips signing and notarization — for local
testing only; Gatekeeper refuses that build on other Macs.

## 3. Release from GitHub Actions

`.github/workflows/release.yml` builds, signs, notarizes and attaches the .dmg
and .zip to a **draft** GitHub release when you push a tag:

```bash
npm version 1.0.1          # bumps package.json and tags v1.0.1
git push --follow-tags
```

Repository secrets it reads (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `MAC_CERTIFICATE_P12` | The Developer ID Application certificate **with its private key**, exported from Keychain Access as `.p12`, then base64: `base64 -i DeveloperID.p12 \| pbcopy` |
| `MAC_CERTIFICATE_PASSWORD` | The password you gave the `.p12` export |
| `APPLE_API_KEY_P8` | The content of `AuthKey_XXXXXXXXXX.p8` (the whole text, BEGIN/END lines included) |
| `APPLE_API_KEY_ID` | The key's ID |
| `APPLE_API_ISSUER` | The Issuer ID |

Review the draft release on GitHub and publish it.

## 4. What the app is allowed to do

`build/entitlements.mac.plist` keeps the hardened runtime as tight as Electron
allows: JIT for V8 and nothing else of note. The app is not sandboxed (a
Developer ID app does not have to be); it only makes outgoing HTTPS requests
to the Cipi API of the servers you add, reads the dump files you pick in the
Open panel, and stores its data in
`~/Library/Application Support/Cipi/`. API tokens are encrypted with Electron
`safeStorage`, whose key is kept in your login Keychain ("Cipi Safe Storage").

## 5. Before the first release

- Bump `version` in `package.json`.
- `appId` in `electron-builder.yml` is `sh.cipi.desktop`: change it before the
  first public release if you want another bundle identifier — it is what
  macOS keys the Keychain item and the notification permission on.
- Replace `build/icon.png` (1024×1024) if you want a different icon.
