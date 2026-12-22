#!/usr/bin/env bash
# Builds Cipi.app and its .dmg on a Mac with Apple silicon, as release.yml does.
# Signs and notarizes them when the APPLE_* variables of docs/SIGNING.md are set.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[ "$(uname -sm)" = "Darwin arm64" ] || { echo "This needs a Mac with Apple silicon." >&2; exit 1; }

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

cd apps/desktop
npm ci
npm run tauri build -- "${config[@]}"
./scripts/build-macos-dmg.sh
