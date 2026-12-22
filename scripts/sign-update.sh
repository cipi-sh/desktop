#!/usr/bin/env bash
# Signs files for the updater with the key of `tauri signer generate`.
#
#   sign-update.sh FILE...
#
# Each FILE gets FILE.minisig, a standard minisign signature: what cipid checks
# before it installs anything. The same signature in Tauri's own wrapping
# (base64) is left in FILE.sig for the updater of Cipi 2.
#
# Reads TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD, and
# TAURI_UPDATER_PUBKEY to check every signature it made.
set -euo pipefail

: "${TAURI_SIGNING_PRIVATE_KEY:?Set TAURI_SIGNING_PRIVATE_KEY (docs/SIGNING.md)}"
: "${TAURI_UPDATER_PUBKEY:?Set TAURI_UPDATER_PUBKEY (docs/SIGNING.md)}"
export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
key="$(printf '%s' "$TAURI_UPDATER_PUBKEY" | base64 --decode | tail -n 1)"

for file in "$@"; do
  file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  # `|| exit`: in the bash 3.2 of macOS, `set -e` lets a failed subshell go by.
  (cd "$root/apps/desktop" && npx --no-install tauri signer sign "$file" > /dev/null) || exit 1
  base64 --decode < "$file.sig" > "$file.minisig"
  minisign -V -H -P "$key" -m "$file" -x "$file.minisig" > /dev/null \
    || { echo "::error::The signature of $(basename "$file") does not match TAURI_UPDATER_PUBKEY: the secret and the variable are not a pair"; exit 1; }
  echo "signed $(basename "$file")"
done
