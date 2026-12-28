#!/usr/bin/env bash
# Builds Cipi.app and its .dmg on a Mac with Apple silicon, as release.yml does.
#
#   scripts/build-mac.sh                    # signed and notarized
#   SKIP_NOTARIZE=1 scripts/build-mac.sh    # signed only, to try it on this Mac
#
# scripts/signing.sh gets the certificate and the login ready, once. Without a
# Developer ID certificate the app is not signed, and opens on this Mac only.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/lib/apple.sh
[ "$(uname -sm)" = "Darwin arm64" ] || { echo "This needs a Mac with Apple silicon." >&2; exit 1; }

# Before the build, and not after half an hour of it.
signed='' notarized=''
if find_certificate; then
  signed=1
  echo "Signing as $cert_name"
  if [ -z "${SKIP_NOTARIZE:-}" ]; then
    find_login || { echo "error: no login to notarize with ($login_problem). Run scripts/signing.sh, or set SKIP_NOTARIZE=1." >&2; exit 1; }
    notarized=1
  fi
elif [ -n "${APPLE_SIGNING_IDENTITY:-}" ] || [ "${cert_problem#no }" = "$cert_problem" ]; then
  echo "error: $cert_problem" >&2
  exit 1
else
  echo "No Developer ID certificate here: the app will open on this Mac only. scripts/signing.sh sets one up." >&2
fi
# Tauri notarizes when it finds these. This does it below, the .dmg too.
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH

if [ -n "${TAURI_UPDATER_PUBKEY:-}" ]; then
  CIPI_UPDATE_PUBLIC_KEY="$(printf '%s' "$TAURI_UPDATER_PUBKEY" | base64 --decode | tail -n 1)"
  export CIPI_UPDATE_PUBLIC_KEY
fi

binaries=(cipi-local cipid cipi-helper cipi-forward)
cargo build --release "${binaries[@]/#/--package=}"
mkdir -p apps/desktop/src-tauri/binaries
for name in "${binaries[@]}"; do
  cp "target/release/$name" "apps/desktop/src-tauri/binaries/$name-aarch64-apple-darwin"
done

config=(--config src-tauri/tauri.bundle-macos.conf.json)
if command -v php >/dev/null && command -v composer >/dev/null; then
  node scripts/connectors.mjs
  config+=(--config src-tauri/tauri.connectors.conf.json)
else
  echo "No PHP and Composer here: this app will have no Servers > Providers." >&2
fi

(cd apps/desktop && npm ci && npm run tauri build -- "${config[@]}") || exit 1

# The app first: the .dmg holds it with Apple's answer attached.
app=target/release/bundle/macos/Cipi.app
version="$(node -p 'require("./apps/desktop/src-tauri/tauri.conf.json").version')"
dmg="target/release/bundle/dmg/Cipi_${version}_aarch64.dmg"
if [ -n "$notarized" ]; then notarize "$app" || exit 1; fi
apps/desktop/scripts/build-macos-dmg.sh
if [ -n "$notarized" ]; then notarize "$dmg" || exit 1; fi

printf '\n%s\n%s\n' "$app" "$dmg"
if [ -z "$signed" ]; then echo "Not signed: for this Mac only."
elif [ -z "$notarized" ]; then echo "Signed, not notarized: other Macs refuse it."
else echo "Signed and notarized: ready to give out."
fi
