#!/usr/bin/env bash
#
# release-mac.sh: build, sign and notarize Cipi on this Mac, and leave a DRAFT
# release on GitHub with what a Mac needs to install it and to update to it.
#
#   scripts/release.sh --version 3.0.1 --no-tag   # first: the version and its date
#   scripts/release-mac.sh --check                # is everything ready? builds nothing
#   scripts/release-mac.sh
#
# It makes no Linux packages. release.yml adds them to the draft, on GitHub.
#
# scripts/signing.sh gets the certificate and the login with Apple ready, once.
# To use others, see scripts/lib/apple.sh. The key that signs updates is in
# ~/.tauri/cipi-updater.key, or in TAURI_SIGNING_PRIVATE_KEY and
# TAURI_SIGNING_PRIVATE_KEY_PASSWORD (docs/SIGNING.md).
#
# macOS comes with bash 3.2: nothing newer than that here, and `set -e` does not
# stop at a subshell that fails.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/lib/apple.sh

repo=cipi-sh/desktop
update_key="$HOME/.tauri/cipi-updater.key"
unset SKIP_NOTARIZE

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
  -h | --help) sed -n '3,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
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
if ! find_certificate; then
  problem "$cert_problem: scripts/signing.sh"
else
  ok "$cert_name"
  [ "$cert_g2" = 1 ] || printf '      It stops signing on 1 February 2027: scripts/signing.sh\n'
  # Now, and not after half an hour of building.
  if find_login; then
    ok "Apple accepts the login"
  else
    problem "no login to notarize with ($login_problem): scripts/signing.sh"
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
step "Building, signing and notarizing"
scripts/build-mac.sh

app=target/release/bundle/macos/Cipi.app
dmg="target/release/bundle/dmg/Cipi_${version}_aarch64.dmg"
[ -d "$app" ] || die "$app is not there"
[ -f "$dmg" ] || die "$dmg is not there"

step "Checking"
built="$("$app/Contents/MacOS/cipi-local" --version)" || die "the signed cipi-local does not run"
case "$built" in
  *"$version"*) ok "the app runs, and says $built" ;;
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
gatekeeper_accepts "$tmp/Cipi.app" || die "the app does not pass the checks once out of $name.app.tar.gz"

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

Nobody sees it yet. Have GitHub add the Linux packages to it, and wait for them:

  gh workflow run release.yml --repo $repo -f version=$version

Download the .dmg from the draft, try it, better on another Mac, then publish:

  gh release edit $tag --repo $repo --draft=false
END
