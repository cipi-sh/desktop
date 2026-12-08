#!/usr/bin/env bash
# Node <major> (Cipi's default is 22): the official darwin-arm64 build, repacked.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
VERSION=$(curl -fsSL https://nodejs.org/dist/index.json | python3 -c "import sys,json; print([r['version'] for r in json.load(sys.stdin) if r['version'].startswith('v$SERIES.')][0][1:])")
curl -fsSL -o node.tgz "https://nodejs.org/dist/v$VERSION/node-v$VERSION-darwin-arm64.tar.gz"
DEST="$WORK/node-$SERIES"; rm -rf "$DEST" && mkdir -p "$DEST"
tar xzf node.tgz --strip-components 1 -C "$DEST"
echo "$VERSION" > "$DEST/VERSION"
pack node "$SERIES" "$DEST"
