# shellcheck shell=bash disable=SC2034
# What signing and notarizing have in common, for signing.sh, build-mac.sh and
# release-mac.sh. Source it: it does nothing by itself.
#
# It finds everything in the keychain. To say otherwise, set:
#   APPLE_SIGNING_IDENTITY   the certificate: its name, or its 40-character code
#   CIPI_NOTARY_PROFILE      the login notarytool saved, when not cipi-notary
#   APPLE_API_KEY, APPLE_API_ISSUER, APPLE_API_KEY_PATH   a key of App Store
#                            Connect, in place of that login
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID               or these three
#
# macOS comes with bash 3.2: nothing newer than that here.

notary_profile="${CIPI_NOTARY_PROFILE:-cipi-notary}"
cert_problem='' login_problem=''

# The Developer ID certificates that can sign on this Mac, the best first, as
#   1 20310914 0123ABCD… Developer ID Application: Your Name (AB12CD34EF)
# The first column is 1 when Apple's G2 authority issued it, the second its last day.
developer_ids() {
  local dir usable file
  dir="$(mktemp -d)"
  usable="$(security find-identity -v -p codesigning | sed -n 's/^ *[0-9]*) \([0-9A-F]\{40\}\) "Developer ID Application: .*/\1/p')"
  security find-certificate -a -c "Developer ID Application" -p 2> /dev/null \
    | awk -v dir="$dir" '/BEGIN CERTIFICATE/ { file = dir "/" ++n ".pem" } file { print > file }'
  for file in "$dir"/*.pem; do
    [ -f "$file" ] || continue
    openssl x509 -in "$file" -noout -fingerprint -sha1 -issuer -enddate -subject -nameopt utf8,sep_multiline,sname | awk '
      # "issuer" and "subject" open a list of one name a line.
      /^(issuer|subject)=/ { part = $0; sub(/=.*/, "", part); next }
      /Fingerprint=/ { code = $0; sub(/.*=/, "", code); gsub(/:/, "", code) }
      /^notAfter=/ {
        split(substr($0, 10), d, / +/)
        day = sprintf("%04d%02d%02d", d[4], (index("JanFebMarAprMayJunJulAugSepOctNovDec", d[1]) + 2) / 3, d[2])
      }
      part == "issuer" && /^ *OU *= *G2 *$/ { g2 = 1 }
      part == "subject" && /^ *CN *=/ { name = $0; sub(/^ *CN *= */, "", name) }
      END { print g2 + 0, day, code, name }'
  done | while read -r g2 day code name; do
    case "$usable" in *"$code"*) echo "$g2 $day $code $name" ;; esac
  done | sort -u | sort -r
  rm -rf "$dir"
}

# Picks the certificate: sets APPLE_SIGNING_IDENTITY, and team, cert_name,
# cert_day and cert_g2. When it cannot, says why in cert_problem.
find_certificate() {
  local every all code
  cert_problem=''
  every="$(developer_ids)"
  all="$every"
  if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
    all="$(grep -F -- "$APPLE_SIGNING_IDENTITY" <<< "$all" || true)"
  fi
  if [ -z "$all" ]; then
    cert_problem="no Developer ID Application certificate in the keychain${APPLE_SIGNING_IDENTITY:+ called $APPLE_SIGNING_IDENTITY}"
    return 1
  fi
  if [ "$(cut -d ' ' -f 4- <<< "$all" | sort -u | grep -c .)" -gt 1 ]; then
    cert_problem="certificates of more than one team. Set APPLE_SIGNING_IDENTITY to the name of one:
$(cut -d ' ' -f 4- <<< "$all" | sort -u | sed 's/^/        /')"
    return 1
  fi
  read -r cert_g2 cert_day code cert_name <<< "$all"
  team="$(sed -n 's/^.*(\([A-Z0-9]\{10\}\))$/\1/p' <<< "$cert_name")"
  # Two of one name, such as the old one and its replacement: only the code
  # tells codesign which.
  if [ "$(grep -c -F -- " $cert_name" <<< "$every")" -gt 1 ]; then
    export APPLE_SIGNING_IDENTITY="$code"
  else
    export APPLE_SIGNING_IDENTITY="$cert_name"
  fi
  cert_day="${cert_day:0:4}-${cert_day:4:2}-${cert_day:6:2}"
}

# Sets notary, the arguments notarytool logs in with, and asks Apple if it takes
# them. When it does not, says why in login_problem.
find_login() {
  local said
  login_problem=''
  if [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_ISSUER:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ]; then
    notary=(--key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER")
  elif [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_PASSWORD:-}" ]; then
    notary=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "${APPLE_TEAM_ID:-$team}")
  else
    notary=(--keychain-profile "$notary_profile")
  fi
  if ! said="$(xcrun notarytool history "${notary[@]}" 2>&1)"; then
    case "$said" in
      *"No Keychain password item"*) login_problem="none saved yet" ;;
      *) login_problem="$(grep -m 1 . <<< "$said" || true)" ;;
    esac
    return 1
  fi
}

# Whether macOS would open it on the Mac of whoever downloads it.
gatekeeper_accepts() {
  local kind said
  case "$1" in
    *.dmg) kind=(-t open --context context:primary-signature) ;;
    *) kind=(-t exec) ;;
  esac
  codesign --verify --deep --strict "$1" || return 1
  xcrun stapler validate -q "$1" || return 1
  said="$(spctl -a "${kind[@]}" -vv "$1" 2>&1)" || { echo "$said" >&2; return 1; }
  grep -q "source=Notarized Developer ID" <<< "$said" || { echo "$said" >&2; return 1; }
}

# Sends a signed .app or .dmg to Apple, waits, and attaches the answer to it, so
# that it opens without a connection too.
notarize() {
  local file="$1" name dir upload id status try
  name="$(basename "$file")"
  dir="$(mktemp -d)"
  upload="$file"
  case "$file" in
    *.app)
      upload="$dir/$name.zip"
      ditto -c -k --sequesterRsrc --keepParent "$file" "$upload" || return 1
      ;;
  esac
  printf '\n==> Apple checks %s: minutes, or hours the first time\n' "$name"
  xcrun notarytool submit "$upload" "${notary[@]}" --wait --output-format json > "$dir/answer" || true
  id="$(sed -n 's/.*"id" *: *"\([^"]*\)".*/\1/p' "$dir/answer")"
  status="$(sed -n 's/.*"status" *: *"\([^"]*\)".*/\1/p' "$dir/answer")"
  rm -rf "$dir"
  if [ "$status" != Accepted ]; then
    if [ -z "$id" ]; then
      echo "error: Apple did not answer about $name. Try again." >&2
    else
      echo "error: Apple says ${status:-nothing} of $name. Why:" >&2
      xcrun notarytool log "$id" "${notary[@]}" >&2 || true
    fi
    return 1
  fi
  # The ticket can take a moment to be there after the answer.
  for try in 1 2 3 4; do
    if xcrun stapler staple -q "$file"; then break; fi
    [ "$try" -lt 4 ] || { echo "error: the ticket of $name is not there yet: xcrun stapler staple \"$file\"" >&2; return 1; }
    sleep "${CIPI_STAPLE_WAIT:-15}"
  done
  gatekeeper_accepts "$file" || { echo "error: macOS would not open $name" >&2; return 1; }
  echo "  ok  $name is signed and notarized"
}
