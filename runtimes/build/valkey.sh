#!/usr/bin/env bash
# Valkey <series> (Ubuntu 24.04's series), without TLS: local only.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
VERSION=$(git ls-remote --tags https://github.com/valkey-io/valkey.git | grep -oE "refs/tags/$SERIES\.[0-9]+$" | sed 's#refs/tags/##' | sort -V | tail -1)
rm -rf valkey && git clone -q --depth 1 --branch "$VERSION" https://github.com/valkey-io/valkey.git
make -C valkey -j"$(sysctl -n hw.ncpu)" BUILD_TLS=no
DEST="$WORK/valkey-$SERIES"; rm -rf "$DEST" && mkdir -p "$DEST/bin"
cp valkey/src/valkey-server valkey/src/valkey-cli "$DEST/bin/"
echo "$VERSION" > "$DEST/VERSION"
pack valkey "$SERIES" "$DEST"
