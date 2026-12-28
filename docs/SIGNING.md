# Signing and releasing

Cipi for desktop is distributed from GitHub Releases, outside the Mac App Store:
a **Developer ID** app for Apple silicon, signed, run under the hardened runtime
and notarized by Apple; and `.deb`, `.rpm` and Arch packages for Linux. There is
also a headless archive, without the app, for computers that only need the local
environment and its command line.

## Release

```bash
scripts/release.sh --version 3.1.0
```

It bumps the version in the manifests, commits, tags and pushes. The tag starts
[`release.yml`](../.github/workflows/release.yml), which builds and signs
everything and leaves a **draft** release. Before that, write what is new in
`CHANGELOG.md` under `## [3.1.0]`: it becomes the text of the release and what
the app shows when it offers the update, and the workflow stops without it.

Read the draft on GitHub, try the files, then **publish** it. Publishing starts
[`updates.yml`](../.github/workflows/updates.yml), and from then on installed
apps are offered the version. A version such as `3.1.0-rc.1` is a prerelease,
offered only to those who chose that channel in Settings.

### From a Mac

When GitHub has no Mac to build on, or you would rather not give it your
certificate:

```bash
scripts/release.sh --version 3.1.0 --no-tag
scripts/release-mac.sh
gh workflow run release.yml --repo cipi-sh/desktop -f version=3.1.0
```

The first pushes the version without a tag, so `release.yml` does not start. The
second builds, signs and notarizes on your Mac, checks the result as the Mac of
whoever downloads it would, and leaves the draft. `scripts/signing.sh` gets the
Mac ready for it, once. The third has GitHub build the Linux packages and headless
archives from the commit of the draft, and add them to it. Publish when it has
ended. That creates the tag:
`release.yml` sees that the version is out and builds nothing, and `updates.yml`
runs as usual. `--check` says what is missing without building.

The draft has no headless archive for a Mac. Copies installed from one hear of
the version but find nothing to install.

The [README](../README.md#3-publish-it-from-your-mac) goes through it from the
start.

## What the repository needs

Settings → Secrets and variables → Actions. They are the same as for Cipi 2.

| Secret | Value |
|---|---|
| `MAC_CERTIFICATE_P12` | The *Developer ID Application* certificate **with its private key**, exported from Keychain Access as `.p12`, then `base64 -i DeveloperID.p12 \| pbcopy` |
| `MAC_CERTIFICATE_PASSWORD` | The password of that export |
| `MAC_SIGNING_IDENTITY` | The identity's name, `Developer ID Application: Your Name (AB12CD34EF)`, from `security find-identity -v -p codesigning` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | To notarize with an Apple ID: the email, an **app-specific password** (account.apple.com → Sign-In and Security) and the 10-character Team ID |
| `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | Or, instead of those three, an App Store Connect API key: the content of the `.p8` file, its Key ID and the Issuer ID |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The key that signs updates, below |

| Variable | Value |
|---|---|
| `TAURI_UPDATER_PUBKEY` | The public half of the key that signs updates |

**Check who issued the certificate.** Those of Apple's first Developer ID
authority stop working on 1 February 2027: the
[README](../README.md#1-get-this-mac-ready-once) says how to tell, and to replace it.
After that, set `MAC_CERTIFICATE_P12` and `MAC_CERTIFICATE_PASSWORD` again. The
identity's name stays the same.

## The key that signs updates

It has nothing to do with the Apple certificate. Make it once:

```bash
cd apps/desktop && npx tauri signer generate -w ~/.tauri/cipi-updater.key
```

The content of `cipi-updater.key` is the secret `TAURI_SIGNING_PRIVATE_KEY`, and
that of `cipi-updater.key.pub` the variable `TAURI_UPDATER_PUBKEY`. If they were
set for Cipi 2, **keep them**: that is what lets it update itself to Cipi 3.

Keep the file where it is on the Mac you release from: `scripts/release-mac.sh`
reads it there.

**Keep the private key safe and backed up.** The public one is compiled into
every build, and an installed app takes no update signed by any other: without
the private key, people would have to download new versions by hand. A build made
without `TAURI_UPDATER_PUBKEY`, as `scripts/build-mac.sh` does unless you set it,
takes no update at all.

## What a release publishes

| File | For |
|---|---|
| `Cipi_MacOS_AppleSilicon_v3-1-0.dmg` | installing on a Mac |
| `….app.tar.gz` | updating on a Mac |
| `….deb`, `….rpm`, `….pkg.tar.zst` | Linux: installing and updating |
| `….headless.tar.gz` | `cipid` and `cipi-local` without the app |
| `*.minisig`, `SHA256SUMS` | checking them: the updater refuses a file that does not pass both |
| `latest.json` | Cipi 2, in the format of Tauri's updater |

`updates.yml` attaches what Cipi 3 reads to a rolling prerelease called
`updates`: `latest.json` and `releases.json`, signed too, and the notes of each
version. Do not delete that release.

## Building a signed app on your Mac

```bash
scripts/signing.sh
```

```bash
scripts/build-mac.sh
```

The first is for once. The second finds the certificate and the login in the
keychain. The [README](../README.md#sign-the-app-with-your-own-certificate) goes
through both, and says what each error means. Without a certificate the script
makes an unsigned app, for your own Mac only.

These say otherwise, for both and for `scripts/release-mac.sh`:

| Variable | What for |
|---|---|
| `APPLE_SIGNING_IDENTITY` | Another certificate: its name, or its 40-character code |
| `CIPI_NOTARY_PROFILE` | Another login saved with `notarytool store-credentials`, in place of `cipi-notary` |
| `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_PATH` | An App Store Connect API key in place of the login: its Key ID, the Issuer ID, and where the `.p8` file is |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Or an Apple ID, an app-specific password and the Team ID, for a Mac without a keychain of its own |
| `SKIP_NOTARIZE=1` | `build-mac.sh` signs and stops there |

The `.dmg` that GitHub builds is signed, and the app in it notarized. The one of
these scripts is notarized itself too, so macOS does not ask about it either.
