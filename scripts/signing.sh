#!/usr/bin/env bash
#
# signing.sh: gets this Mac ready to sign and notarize Cipi. Once per Mac.
#
#   scripts/signing.sh           # goes through it with you, step by step
#   scripts/signing.sh --check   # only says what is missing
#
# Run it again at any time: what is done stays done. README.md, Sign the app
# with your own certificate, says the same by hand.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/lib/apple.sh

step() { printf '\n%s\n' "$*"; }
ok() { printf '  ok  %s\n' "$*"; }
no() { printf '  --  %s\n' "$*"; }
die() { printf '\nerror: %s\n' "$*" >&2; exit 1; }

check_only=
case "${1:-}" in
  "") [ -t 0 ] || die "This asks questions, so it needs a terminal. scripts/signing.sh --check does not." ;;
  --check) check_only=1 ;;
  -h | --help) sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die "unknown argument: $1 (try --help)" ;;
esac
[ "$(uname -s)" = Darwin ] || die "This needs a Mac."

missing=0
enter() { local _; read -r -p "      Press Enter $1. " _; }

# ── 1 ────────────────────────────────────────────────────────────────────────
step "1. Apple's tools"
if xcrun --find notarytool > /dev/null 2>&1 && xcrun --find stapler > /dev/null 2>&1; then
  ok "notarytool and stapler"
else
  die "They come with Xcode, or with the smaller command line tools: xcode-select --install"
fi

# ── 2 ────────────────────────────────────────────────────────────────────────
step "2. The certificate"
until find_certificate; do
  no "$cert_problem"
  case "$cert_problem" in no*) ;; *) exit 1 ;; esac
  [ -z "$check_only" ] || { missing=1; break; }
  cat << 'END'

      Only the Account Holder of a paid Apple Developer account can make it.

      a. Keychain Access opens. In its menu: Certificate Assistant, then
         "Request a Certificate From a Certificate Authority…". Write your
         email, choose "Saved to disk", and save the file.
      b. The browser opens. Choose "Developer ID Application", then
         "G2 Sub-CA", and upload that file.
      c. Download the certificate and double-click it.

      Another Mac has it already? There, in Keychain Access → My Certificates,
      export it as a .p12, and open that file here.

END
  enter "to open them"
  open -a "Keychain Access" || true
  open "https://developer.apple.com/account/resources/certificates/add" || true
  enter "when the certificate is in the keychain"
done
if [ -z "$cert_problem" ]; then
  ok "$cert_name"
  if [ "$cert_g2" = 1 ]; then
    ok "it signs until $cert_day"
  else
    no "Apple's old authority issued it: it stops signing on 1 February 2027"
    echo "      Make a new one in the same way, choosing G2 Sub-CA. This Mac then uses that one."
    echo "      Do not revoke the old one: what it signed would not install any more."
  fi
fi

# ── 3 ────────────────────────────────────────────────────────────────────────
step "3. The login Apple checks the app with"
if [ -n "$cert_problem" ]; then
  no "the certificate comes first"
else
  until find_login; do
    no "$login_problem"
    [ -z "$check_only" ] || { missing=1; break; }
    case "$login_problem" in
      *403* | *agreement*) die "Apple has terms for you to accept first: https://developer.apple.com/account" ;;
    esac
    [ "${notary[0]}" = --keychain-profile ] || die "Apple does not take what the APPLE_ variables say. Correct them, or unset them to save a login here."
    cat << 'END'

      It takes an app-specific password, not the one of your Apple Account.
      The browser opens: Sign-In and Security → App-Specific Passwords → +.
      Call it "Cipi", and copy it. notarytool asks for it here, and keeps it
      in the keychain.

END
    enter "to open it"
    open "https://account.apple.com/account/manage" || true
    read -r -p "      The email of your Apple Account: " email
    xcrun notarytool store-credentials "$notary_profile" --apple-id "$email" --team-id "$team" || true
  done
  [ -n "$login_problem" ] || ok "Apple accepts it"
fi

# ── 4 ────────────────────────────────────────────────────────────────────────
step "4. A trial"
if [ "$missing" -gt 0 ] || [ -n "$cert_problem$login_problem" ]; then
  no "once the rest is there"
  printf '\nRun scripts/signing.sh to put it right.\n'
  exit 1
fi
trial="$(mktemp -d)"
trap 'rm -rf "$trial"' EXIT
cp /usr/bin/true "$trial/trial"
[ -n "$check_only" ] || echo "      If macOS asks whether codesign may use the key, choose Always Allow."
if codesign --force --options runtime --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$trial/trial" 2> "$trial/said" \
  && codesign --verify --strict "$trial/trial" 2>> "$trial/said"; then
  ok "this Mac signs"
else
  sed 's/^/      /' "$trial/said" >&2
  die "It does not sign: README.md, If it does not work, says what each error means."
fi

cat << 'END'

Ready. From now on:

  scripts/build-mac.sh      builds the app and its .dmg, signed and notarized
  scripts/release-mac.sh    does that, and leaves the draft of a release

Keep a copy of the certificate: Keychain Access → My Certificates → export it
with its key as a .p12, and put that and its password in a safe place.
END
