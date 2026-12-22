#!/bin/sh
# Cipi headless installer: the CLI, daemon and helper, without the desktop app.
#
#   curl -fsSL https://raw.githubusercontent.com/cipi-sh/desktop/main/scripts/install.sh | sh
#
# Environment:
#   CIPI_VERSION=<tag>       install this release (e.g. v2.2.0) instead of the
#                            latest stable one
#   CIPI_INSTALL_DIR=<dir>   install here instead of ~/.cipi/bin (no spaces,
#                            %, $, quotes or backslashes)
#   CIPI_NO_MODIFY_PATH=1    don't run `cipi-local path install`
#
# The download is checked against the release's SHA256SUMS. Docs:
# https://github.com/cipi-sh/desktop/blob/main/docs/guide/headless.md

set -eu

RELEASES="https://github.com/cipi-sh/desktop/releases/download"
RECEIPT="cipi-install-receipt"
LICENSES="cipi-licenses.txt"
MIN_GLIBC_MINOR=34

say() {
    printf '%s\n' "$*"
}

die() {
    printf 'error: %s\n' "$*" >&2
    exit 1
}

need() {
    command -v "$1" >/dev/null 2>&1 || die "this installer needs '$1'; install it and re-run"
}

fetch() {
    curl -fsSL --proto '=https' --tlsv1.2 --retry 3 -o "$2" "$1"
}

detect_platform() {
    os_name=$(uname -s)
    machine=$(uname -m)
    case "$os_name" in
        Linux)
            OS="Linux"
            case "$machine" in
                x86_64 | amd64) ARCH="x86_64" ;;
                aarch64 | arm64) ARCH="Arm64" ;;
                *) die "unsupported architecture: Linux $machine (Cipi supports x86_64 and arm64)" ;;
            esac
            ;;
        Darwin)
            OS="MacOS"
            if [ "$machine" = "x86_64" ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = "1" ]; then
                machine="arm64"
            fi
            case "$machine" in
                arm64) ARCH="AppleSilicon" ;;
                *) die "unsupported architecture: macOS $machine (Cipi supports Apple Silicon Macs only)" ;;
            esac
            ;;
        *) die "unsupported OS: $os_name (Cipi supports Linux and macOS)" ;;
    esac
}

# The Linux build links against glibc 2.34+. musl distros (e.g. Alpine) and
# older glibc can't load it, so stop before downloading anything.
check_glibc() {
    [ "$OS" = "Linux" ] || return 0
    glibc=$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{print $2}')
    [ -n "$glibc" ] \
        || die "Cipi's Linux build needs glibc 2.$MIN_GLIBC_MINOR or newer, and this system doesn't use glibc (musl distros such as Alpine aren't supported)"
    major=${glibc%%.*}
    minor=${glibc#*.}
    minor=${minor%%.*}
    case "$major$minor" in
        *[!0-9]*) die "could not read the glibc version ('$glibc'); Cipi needs glibc 2.$MIN_GLIBC_MINOR or newer" ;;
    esac
    if [ "$major" -lt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -lt "$MIN_GLIBC_MINOR" ]; }; then
        die "this system has glibc $glibc; Cipi's Linux build needs glibc 2.$MIN_GLIBC_MINOR or newer (e.g. Ubuntu 22.04, Debian 12, RHEL 9 or later)"
    fi
}

refuse_desktop_app() {
    if [ "$OS" = "MacOS" ]; then
        set -- "/Applications/Cipi.app" "${HOME:-/nonexistent}/Applications/Cipi.app"
    else
        set -- "/usr/bin/cipid"
    fi
    for gui in "$@"; do
        if [ -e "$gui" ]; then
            die "the Cipi desktop app is installed ($gui). A headless install can't run alongside it; remove it with \`cipi-local uninstall\` first, then re-run this script"
        fi
    done
}

# Print the browser_download_url values inside the "stable" entry of
# latest.json, one per line. The manifest is serde output with "stable"
# written before "rc", so the stable entry is the text between those keys,
# whether the JSON is pretty-printed or compact.
stable_urls() {
    flat=$(tr -d '\r\n' <"$1")
    stable=$(printf '%s\n' "$flat" | sed -n 's/.*"stable"[[:space:]]*:\(.*\)"rc"[[:space:]]*:.*/\1/p')
    if [ -z "$stable" ]; then
        stable=$(printf '%s\n' "$flat" | sed -n 's/.*"stable"[[:space:]]*:\(.*\)$/\1/p')
    fi
    printf '%s\n' "$stable" | awk '{
        n = split($0, parts, /"browser_download_url"[ \t]*:[ \t]*"/)
        for (i = 2; i <= n; i++) {
            u = parts[i]
            sub(/".*/, "", u)
            print u
        }
    }'
}

resolve_url() {
    if [ -n "${CIPI_VERSION:-}" ]; then
        case "$CIPI_VERSION" in
            *[!0-9A-Za-z.-]*) die "CIPI_VERSION must be a release tag such as v2.2.0, got '$CIPI_VERSION'" ;;
        esac
        TAG="v${CIPI_VERSION#v}"
        dashed="v$(printf '%s' "${TAG#v}" | tr '.' '-')"
        URL="$RELEASES/$TAG/Cipi_${OS}_${ARCH}_${dashed}.headless.tar.gz"
        SUMS_URL="$RELEASES/$TAG/SHA256SUMS"
        return
    fi
    fetch "$RELEASES/updates/latest.json" "$TMP/latest.json" || die "could not download $RELEASES/updates/latest.json"
    URL=""
    SUMS_URL=""
    stable_urls "$TMP/latest.json" >"$TMP/urls"
    while IFS= read -r u; do
        case "$u" in
            */"Cipi_${OS}_${ARCH}_"*.headless.tar.gz) URL="$u" ;;
            */SHA256SUMS) SUMS_URL="$u" ;;
        esac
    done <"$TMP/urls"
    [ -n "$URL" ] \
        || die "no headless build published for $OS/$ARCH in the latest stable release; set CIPI_VERSION=<tag> to pick a release"
    [ -n "$SUMS_URL" ] || SUMS_URL="${URL%/*}/SHA256SUMS"
    TAG=$(basename "$(dirname "$URL")")
}

sha256_of() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | awk '{print $1}'
    else
        shasum -a 256 "$1" | awk '{print $1}'
    fi
}

verify_checksum() {
    fetch "$SUMS_URL" "$TMP/SHA256SUMS" || die "could not download $SUMS_URL"
    want=$(awk -v n="$NAME" '$2 == n || $2 == "*" n { print $1; exit }' "$TMP/SHA256SUMS")
    [ -n "$want" ] || die "$NAME is not listed in $SUMS_URL"
    got=$(sha256_of "$TMP/$NAME")
    [ "$got" = "$want" ] || die "checksum mismatch for $NAME (expected $want, got $got); the download is corrupt or incomplete; try again"
}

payload_files() {
    if [ "$OS" = "MacOS" ]; then
        say "cipi-helper cipi-forward cipid cipi-local $LICENSES $RECEIPT"
    else
        say "cipi-helper cipid cipi-local $LICENSES $RECEIPT"
    fi
}

extract_and_check() {
    mkdir "$TMP/x"
    tar -xzf "$TMP/$NAME" -C "$TMP/x" || die "could not extract $NAME"
    for f in $(payload_files); do
        p="$TMP/x/cipi/$f"
        if [ -L "$p" ] || [ ! -f "$p" ]; then
            die "$NAME is missing cipi/$f"
        fi
    done
    receipt=$(tr -d ' \t\r\n' <"$TMP/x/cipi/$RECEIPT")
    [ "$receipt" = "headless" ] || die "$NAME is not a headless build (its install receipt says '$receipt')"
}

install_files() {
    mkdir -p "$DIR" || die "could not create $DIR"
    for f in $(payload_files); do
        mode=0755
        if [ "$f" = "$RECEIPT" ] || [ "$f" = "$LICENSES" ]; then
            mode=0644
        fi
        tmp_target="$DIR/.$f.cipi-install.$$"
        install -m "$mode" "$TMP/x/cipi/$f" "$tmp_target" || die "could not write $tmp_target"
        mv -f "$tmp_target" "$DIR/$f" || die "could not install $DIR/$f"
    done
}

# A field from `cipi-local status --json` (pretty-printed, one key per line).
status_field() {
    "$DIR/cipi-local" status --json 2>/dev/null \
        | sed -n "s/^ *\"$1\": *\"\{0,1\}\([^\",]*\)\"\{0,1\},\{0,1\}\$/\1/p" \
        | head -n 1
}

warn() {
    printf 'warning: %s\n' "$*" >&2
}

# The absolute executable a pid runs, from the kernel rather than argv[0].
# Linux appends " (deleted)" once that file has been renamed over, which is
# exactly the upgrade case, so drop it.
pid_exe() {
    if [ "$OS" = "Linux" ]; then
        exe=$(readlink "/proc/$1/exe" 2>/dev/null) || return 1
        say "${exe% (deleted)}"
    else
        command -v lsof >/dev/null 2>&1 || return 1
        lsof -a -p "$1" -d txt -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1
    fi
}

# The pid of a daemon running from this install's directory, if any. Another
# install's daemon (a different CIPI_INSTALL_DIR) is left alone.
own_daemon_pid() {
    pid=$(status_field daemon_pid)
    [ -n "$pid" ] || return 1
    real_dir=$(cd "$DIR" && pwd -P) || return 1
    [ "$(pid_exe "$pid")" = "$real_dir/cipid" ] || return 1
    say "$pid"
}

# Whether that pid is the main process of the `cipi` systemd user unit, which
# `cipi-local daemon install` registers. Only then can a restart reproduce how it
# was launched; a daemon started by hand may carry its own arguments.
systemd_owns_pid() {
    command -v systemctl >/dev/null 2>&1 \
        && [ "$(systemctl --user show -p MainPID --value cipi 2>/dev/null)" = "$1" ]
}

port_cap_granted() {
    [ "$OS" = "Linux" ] && command -v getcap >/dev/null 2>&1 \
        && getcap "$DIR/cipid" 2>/dev/null | grep -q cap_net_bind_service
}

# Re-running the installer over a live install replaces the binaries under a
# running daemon, which keeps the old version until it restarts. On Linux the
# old daemon can't re-exec its renamed-over binary, so its systemd unit is
# restarted; a daemon started by hand is left running with instructions. On
# macOS it re-execs in place with its own arguments.
restart_own_daemon() {
    [ -n "$OLD_PID" ] || return 0
    if [ "$OS" = "Linux" ]; then
        if [ "$OLD_MANAGED" != "1" ]; then
            say "The daemon you started yourself (pid $OLD_PID) is still running the previous"
            say "version; stop it and start it again the same way to load $TAG."
            return 0
        fi
        systemctl --user restart cipi || warn "restarting the cipi service failed"
    else
        "$DIR/cipi-local" restart daemon >/dev/null || warn "restarting the daemon failed"
    fi
    want=${TAG#v}
    tries=0
    while [ "$tries" -lt 10 ]; do
        if [ "$(status_field daemon_version)" = "$want" ]; then
            say "Restarted the running daemon on Cipi $TAG"
            if [ "$HAD_PORT_CAP" = "1" ]; then
                say "Replacing cipid reset its ports 80/443 grant; run"
                say "\`sudo $DIR/cipi-local elevate ports\`, then \`$DIR/cipi-local restart daemon\`."
            fi
            return 0
        fi
        tries=$((tries + 1))
        sleep 1
    done
    say "The daemon isn't running Cipi $TAG yet; check \`$DIR/cipi-local status\` and"
    if [ "$OS" = "Linux" ]; then
        say "run \`systemctl --user restart cipi\`."
    else
        say "run \`sudo $DIR/cipi-local daemon start\` if it is down."
    fi
}

main() {
    need uname
    detect_platform

    [ "$(id -u)" -ne 0 ] \
        || die "don't run this installer as root: Cipi runs as your user. Run it as your normal account; sudo is only needed for later setup steps"
    check_glibc
    refuse_desktop_app

    need curl
    need tar
    need awk
    need sed
    need mktemp
    need install
    command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 \
        || die "this installer needs 'sha256sum' or 'shasum'; install one and re-run"

    [ -n "${HOME:-}" ] || [ -n "${CIPI_INSTALL_DIR:-}" ] || die "HOME is not set; set CIPI_INSTALL_DIR"
    DIR="${CIPI_INSTALL_DIR:-$HOME/.cipi/bin}"
    case "$DIR" in
        *[[:space:]]* | *[%\$\"\'\\]*) die "the install directory '$DIR' contains whitespace or one of % \$ \" ' \\, which the daemon's service registration can't handle; set CIPI_INSTALL_DIR to a plain path" ;;
    esac

    TMP=$(mktemp -d 2>/dev/null || mktemp -d -t cipi-install)
    trap 'rm -rf "$TMP"' EXIT
    trap 'exit 130' INT TERM

    resolve_url
    NAME=${URL##*/}
    say "Downloading Cipi $TAG for $OS/$ARCH"
    say "  $URL"
    fetch "$URL" "$TMP/$NAME" \
        || die "could not download $URL (is $TAG a release with a headless build for $OS/$ARCH?)"
    verify_checksum
    say "Checksum OK"
    extract_and_check
    OLD_PID=""
    OLD_MANAGED=0
    HAD_PORT_CAP=0
    if [ -x "$DIR/cipi-local" ]; then
        OLD_PID=$(own_daemon_pid) || OLD_PID=""
        if [ -n "$OLD_PID" ] && systemd_owns_pid "$OLD_PID"; then
            OLD_MANAGED=1
        fi
        if port_cap_granted; then
            HAD_PORT_CAP=1
        fi
    fi
    install_files
    say "Installed Cipi $TAG into $DIR"
    restart_own_daemon

    command="$DIR/cipi-local"
    if [ "${CIPI_NO_MODIFY_PATH:-}" = "1" ]; then
        say ""
        say "Skipped PATH setup (CIPI_NO_MODIFY_PATH=1). Add $DIR to your PATH yourself,"
        say "or run \`$DIR/cipi-local path install\` later."
    elif "$DIR/cipi-local" path install; then
        command="cipi-local"
    else
        say ""
        say "Could not add Cipi to your PATH automatically. Add $DIR to your PATH yourself,"
        say "or run \`$DIR/cipi-local path install\` later."
    fi

    say ""
    say "Next steps:"
    if [ "$OS" = "MacOS" ]; then
        say "  sudo $DIR/cipi-local daemon install    # run the daemon now and at boot"
    else
        say "  $command daemon install    # run the daemon now and at boot"
    fi
    say "  $command install php 8.5"
    say "  sudo $DIR/cipi-local elevate    # trust the CA, .test resolver, ports 80/443"
    say ""
    say "sudo needs the full path because its PATH doesn't include $DIR."
    say "Docs: https://github.com/cipi-sh/desktop/blob/main/docs/guide/headless.md"
}

main "$@"
