#!/usr/bin/env bash
#
# release-mac.sh: build, sign and notarize Cipi on this Mac, and leave a DRAFT
# release on GitHub with what a Mac needs to install it and to update to it.
#
#   scripts/release.sh --version 3.0.1 --no-tag   # first: the version and its date
#   scripts/release-mac.sh --check                # is everything ready? builds nothing
#   scripts/release-mac.sh
#
# It makes no Linux packages. release.yml makes those too, on GitHub.
#
# What it needs it finds by itself (docs/SIGNING.md). To say otherwise, set:
#   APPLE_SIGNING_IDENTITY   the certificate, when the keychain has more than one
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID
#   APPLE_API_KEY, APPLE_API_ISSUER, APPLE_API_KEY_PATH   in place of those three
#   TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD
#
# macOS comes with bash 3.2: nothing newer than that here, and `set -e` does not
# stop at a subshell that fails.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

repo=cipi-sh/desktop
update_key="$HOME/.tauri/cipi-updater.key"

step() { printf '\n==> %s\n' "$*"; }
ok() { printf '  ok  %s\n' "$*"; }
die() { printf '\nerror: %s\n' "$*" >&2; exit 1; }

# What is missing is said all at once, not one thing for each try.
problems=0
problem() { printf '  --  %s\n' "$*" >&2; problems=$((problems + 1)); }

check_only=
case "${1:-}" in
  "") ;;
  --check) check_only=1 ;;
  -h | --help) sed -n '3,16p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die "unknown argument: $1 (try --help)" ;;
esac

[ "$(uname -sm)" = "Darwin arm64" ] || die "This needs a Mac with Apple silicon."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# ── Tools ────────────────────────────────────────────────────────────────────
step "Tools"
for tool in git cargo node npm php composer gh minisign; do
  command -v "$tool" > /dev/null || problem "$tool is missing"
done
xcrun --find notarytool > /dev/null 2>&1 || problem "notarytool is missing: xcode-select --install"
[ "$problems" -eq 0 ] || die "Install what is missing, then try again. CONTRIBUTING.md has the list; minisign and gh are in Homebrew."
ok "all here"

# ── What is being released ───────────────────────────────────────────────────
step "Version"
version="$(node -p 'require("./apps/desktop/src-tauri/tauri.conf.json").version')"
tag="v$version"
head="$(git rev-parse HEAD)"

cargo run -q -p xtask -- version-check "$tag" || problem "the manifests do not agree on $version"
if ! node scripts/release-notes.mjs --version "$version" --check; then
  problem "CHANGELOG.md does not say what is new in $version"
elif grep -q "^## \[$version\] - unreleased" CHANGELOG.md; then
  problem "$version has no date in CHANGELOG.md: scripts/release.sh --version $version --no-tag"
fi

# The tag will point to this commit, so it has to be the one that is built.
[ -z "$(git status --porcelain --untracked-files=no)" ] || problem "there are changes you have not committed"
if git fetch -q origin main; then
  [ "$head" = "$(git rev-parse FETCH_HEAD)" ] || problem "this is not the latest commit of main on GitHub: git switch main && git pull, or push it"
else
  problem "GitHub does not answer to git fetch origin main"
fi
# A tag of its own (^{}) comes last, with the commit it points to.
tagged="$(git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}" | tail -n 1 | cut -f 1)"
[ -z "$tagged" ] || [ "$tagged" = "$head" ] || problem "$tag is already on GitHub, on another commit"

if [ "$(gh api "repos/$repo" --jq .permissions.push 2> /dev/null)" != true ]; then
  problem "gh cannot write to $repo: gh auth login"
elif draft="$(gh release view "$tag" --repo "$repo" --json isDraft --jq .isDraft 2> /dev/null)"; then
  if [ "$draft" = true ]; then
    problem "$tag already has a draft. If you do not need it: gh release delete $tag --repo $repo"
  else
    problem "$tag is already published: take the next version"
  fi
fi
[ "$problems" -gt 0 ] || ok "$tag, commit ${head:0:7}"

# ── Apple ────────────────────────────────────────────────────────────────────
step "Apple"
identities="$(security find-identity -v -p codesigning | grep '"Developer ID Application: ' || true)"
if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
  identities="$(grep -F -- "$APPLE_SIGNING_IDENTITY" <<< "$identities" || true)"
fi
case "$(grep -c . <<< "$identities" || true)" in
  0) problem "no Developer ID Application certificate in the keychain${APPLE_SIGNING_IDENTITY:+ called $APPLE_SIGNING_IDENTITY} (README.md, Sign the app with your own certificate)" ;;
  1)
    name="${identities#*\"}"; name="${name%\"*}"
    export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:-$name}"
    export APPLE_TEAM_ID="${APPLE_TEAM_ID:-$(sed -n 's/^.*(\([A-Z0-9]\{10\}\))$/\1/p' <<< "$name")}"
    ok "$name"
    ;;
  *)
    problem "more than one certificate. Set APPLE_SIGNING_IDENTITY to the 40-character code of one:"
    printf '%s\n' "$identities" >&2
    ;;
esac

if [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_ISSUER:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ]; then
  unset APPLE_ID APPLE_PASSWORD
  account=(--key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER")
else
  # As the README has it saved: the account of that item is the Apple ID.
  item="$(security find-generic-password -s cipi-notarization 2> /dev/null || true)"
  export APPLE_ID="${APPLE_ID:-$(sed -n 's/^ *"acct"<blob>="\(.*\)"$/\1/p' <<< "$item")}"
  export APPLE_PASSWORD="${APPLE_PASSWORD:-$(security find-generic-password -s cipi-notarization -w 2> /dev/null || true)}"
  account=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "${APPLE_TEAM_ID:-}")
fi
if [ -z "${APPLE_API_KEY_PATH:-}" ] && { [ -z "$APPLE_ID" ] || [ -z "$APPLE_PASSWORD" ]; }; then
  problem 'no password to notarize with: security add-generic-password -a "you@example.com" -s cipi-notarization -w'
elif [ -n "${APPLE_TEAM_ID:-}" ]; then
  # Now, and not after half an hour of building.
  if xcrun notarytool history "${account[@]}" > "$tmp/notarytool" 2>&1; then
    ok "Apple accepts the login"
  else
    problem "Apple refuses the login: $(grep -m 1 . "$tmp/notarytool" || true)"
  fi
fi

# ── The key that signs updates ───────────────────────────────────────────────
step "Updates"
# The public half goes into the app, and updates.yml signs with the secret: the
# key has to be the one GitHub has, or no copy would ever update itself.
if ! TAURI_UPDATER_PUBKEY="$(gh variable get TAURI_UPDATER_PUBKEY --repo "$repo" 2> /dev/null)" || [ -z "$TAURI_UPDATER_PUBKEY" ]; then
  problem "$repo has no TAURI_UPDATER_PUBKEY (docs/SIGNING.md, The key that signs updates)"
elif ! gh secret list --repo "$repo" | grep "^TAURI_SIGNING_PRIVATE_KEY[[:space:]]" > /dev/null; then
  problem "$repo has no TAURI_SIGNING_PRIVATE_KEY: gh secret set TAURI_SIGNING_PRIVATE_KEY --repo $repo < $update_key"
elif [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ ! -f "$update_key" ]; then
  problem "the private key is not in $update_key: put it there, or set TAURI_SIGNING_PRIVATE_KEY"
else
  export TAURI_UPDATER_PUBKEY
  export TAURI_SIGNING_PRIVATE_KEY="${TAURI_SIGNING_PRIVATE_KEY:-$(cat "$update_key" 2> /dev/null || true)}"
  if [ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" ] && [ -t 0 ]; then
    read -r -s -p "      Password of the update key (Enter if it has none): " TAURI_SIGNING_PRIVATE_KEY_PASSWORD
    echo
  fi
  export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
  [ -x apps/desktop/node_modules/.bin/tauri ] || (cd apps/desktop && npm ci --ignore-scripts > /dev/null) || die "npm ci failed in apps/desktop"
  echo "$tag" > "$tmp/try"
  if scripts/sign-update.sh "$tmp/try" > "$tmp/sign" 2>&1; then
    ok "the key is the one GitHub has"
  else
    problem "the update key does not sign: $(tail -n 1 "$tmp/sign")"
  fi
fi

[ "$problems" -eq 0 ] || die "$problems to put right first. Nothing was built."
if [ -n "$check_only" ]; then
  printf '\nReady: scripts/release-mac.sh builds %s.\n' "$tag"
  exit 0
fi

# ── Build ────────────────────────────────────────────────────────────────────
step "Building, signing and notarizing: minutes, or hours the first time"
scripts/build-mac.sh

app=target/release/bundle/macos/Cipi.app
dmg="target/release/bundle/dmg/Cipi_${version}_aarch64.dmg"
[ -d "$app" ] || die "$app is not there"
[ -f "$dmg" ] || die "$dmg is not there"

# What the Mac of whoever downloads it will ask.
accepted() {
  codesign --verify --deep --strict "$1" \
    && xcrun stapler validate -q "$1" \
    && spctl -a -t exec -vv "$1" > "$tmp/spctl" 2>&1 \
    && grep -q "source=Notarized Developer ID" "$tmp/spctl"
}

step "Checking"
accepted "$app" || die "macOS would not open $app: see If it does not work, in README.md"
built="$("$app/Contents/MacOS/cipi-local" --version)" || die "the signed cipi-local does not run"
case "$built" in
  *"$version"*) ok "signed, notarized, and it says $built" ;;
  *) die "the app says $built, not $version" ;;
esac

# ── The files, with the names the updater looks for (release.yml) ────────────
step "Files"
out=target/mac-release
rm -rf "$out"
mkdir -p "$out/files"
name="Cipi_MacOS_AppleSilicon_v${version//./-}"
cp "$dmg" "$out/files/$name.dmg"
# Without the attributes a Mac in daily use adds to files.
COPYFILE_DISABLE=1 /usr/bin/tar -czpf "$out/files/$name.app.tar.gz" -C "$(dirname "$app")" Cipi.app
/usr/bin/tar -xpf "$out/files/$name.app.tar.gz" -C "$tmp"
accepted "$tmp/Cipi.app" || die "the app does not pass the checks once out of $name.app.tar.gz"

scripts/sign-update.sh "$out/files/$name.app.tar.gz"
node scripts/release-notes.mjs --version "$version" --out "$out/files" --archive "$out/files/$name.app.tar.gz" \
  --url "https://github.com/$repo/releases/download/$tag/$name.app.tar.gz"
mv "$out/files/notes.md" "$out/notes.md"
rm "$out/files/$name.app.tar.gz.sig"
(cd "$out/files" && shasum -a 256 -- *.dmg *.app.tar.gz > SHA256SUMS && cat SHA256SUMS) || die "no checksums"

# ── The draft ────────────────────────────────────────────────────────────────
step "Draft release"
create=(gh release create "$tag" --repo "$repo" --draft --target "$head"
  --title "Cipi for desktop $version" --notes-file "$out/notes.md")
case "$version" in *-*) create+=(--prerelease) ;; esac
create+=("$out"/files/*)
if ! "${create[@]}"; then
  printf '\nThe files are ready in %s. Delete the draft, if one was left, and try again:\n\n ' "$out" >&2
  printf ' %q' "${create[@]}" >&2
  echo >&2
  exit 1
fi

cat << END

Nobody sees it yet. Download the .dmg from the draft, try it, better on another
Mac, then publish:

  gh release edit $tag --repo $repo --draft=false
END
