#!/usr/bin/env bash
# MySQL <series> LTS: Oracle's own macOS arm64 build, repacked.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
VERSION=$(curl -fsSL "https://dev.mysql.com/downloads/mysql/$SERIES.html" | grep -oE "mysql-$SERIES\.[0-9]+-macos[0-9]+-arm64\.tar\.gz" | head -1 | sed -E 's/mysql-([0-9.]+)-macos.*/\1/')
FILE=$(curl -fsSL "https://dev.mysql.com/downloads/mysql/$SERIES.html" | grep -oE "mysql-$VERSION-macos[0-9]+-arm64\.tar\.gz" | head -1)
curl -fsSL -o mysql.tgz "https://cdn.mysql.com/Downloads/MySQL-$SERIES/$FILE"
DEST="$WORK/mysql-$SERIES"; rm -rf "$DEST" && mkdir -p "$DEST"
tar xzf mysql.tgz --strip-components 1 -C "$DEST"
echo "$VERSION" > "$DEST/VERSION"
pack mysql "$SERIES" "$DEST"
