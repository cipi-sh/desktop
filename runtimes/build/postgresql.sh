#!/usr/bin/env bash
# PostgreSQL <series> (16, Ubuntu 24.04's), compiled without libraries from
# Homebrew: no OpenSSL (local only), no ICU, libedit of macOS for psql.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
VERSION=$(curl -fsSL "https://ftp.postgresql.org/pub/source/" | grep -oE "v$SERIES\.[0-9]+" | sort -V | tail -1 | tr -d v)
curl -fsSL -o pg.tar.bz2 "https://ftp.postgresql.org/pub/source/v$VERSION/postgresql-$VERSION.tar.bz2"
rm -rf "postgresql-$VERSION" && tar xjf pg.tar.bz2
DEST="$WORK/postgresql-$SERIES"; rm -rf "$DEST"
(cd "postgresql-$VERSION" && ./configure --prefix="$DEST" --without-icu --with-libedit-preferred --without-openssl && make -j"$(sysctl -n hw.ncpu)" world-bin && make install-world-bin)
echo "$VERSION" > "$DEST/VERSION"
pack postgresql "$SERIES" "$DEST"
