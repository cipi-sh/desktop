#!/usr/bin/env bash
# MySQL <series> LTS: Oracle's own macOS arm64 build, repacked.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
# The download page shows the files of the OS it guesses from the browser
# (Windows, for curl) unless asked: os=33 is macOS. Versions can have four
# parts (8.4.13.1), and a hotfix is not always built for every OS.
FILE=$( (curl -fsSL "https://dev.mysql.com/downloads/mysql/$SERIES.html?os=33" || true) \
  | grep -oE "mysql-$SERIES\.[0-9.]+-macos[0-9]+-arm64\.tar\.gz" | sort -uV | tail -1 || true)
# Fallback, should the page change again: the newest tags of the series
# on GitHub, tried on Oracle's CDN for the macOS builds it publishes.
if [ -z "$FILE" ]; then
  for V in $(git ls-remote --tags https://github.com/mysql/mysql-server.git "mysql-$SERIES.*" \
      | grep -oE "mysql-$SERIES\.[0-9.]+$" | sed 's/^mysql-//' | sort -rV | head -3); do
    for OS in macos15 macos14 macos26; do
      if curl -fsIL -o /dev/null "https://cdn.mysql.com/Downloads/MySQL-$SERIES/mysql-$V-$OS-arm64.tar.gz"; then
        FILE="mysql-$V-$OS-arm64.tar.gz"; break 2
      fi
    done
  done
fi
[ -n "$FILE" ] || { echo "::error::No macOS arm64 build of MySQL $SERIES found"; exit 1; }
VERSION=$(echo "$FILE" | sed -E 's/^mysql-([0-9.]+)-macos.*/\1/')
echo "MySQL $VERSION: $FILE"
curl -fsSL --retry 3 -o mysql.tgz "https://cdn.mysql.com/Downloads/MySQL-$SERIES/$FILE"
DEST="$WORK/mysql-$SERIES"; rm -rf "$DEST" && mkdir -p "$DEST"
tar xzf mysql.tgz --strip-components 1 -C "$DEST"
echo "$VERSION" > "$DEST/VERSION"
pack mysql "$SERIES" "$DEST"
