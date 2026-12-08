#!/usr/bin/env bash
# MariaDB <series> (11.4, as Cipi installs from MariaDB's repository),
# compiled: MariaDB publishes no macOS builds. Bundled SSL (wolfSSL) and no
# Homebrew library at run time, so the archive moves to any Mac.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
VERSION=$(curl -fsSL "https://downloads.mariadb.org/rest-api/mariadb/$SERIES/" | python3 -c 'import sys,json; r=[x for x in json.load(sys.stdin)["releases"].values() if "Stable" in x.get("release_status","")]; print(sorted(r,key=lambda x:[int(p) for p in x["release_id"].split(".")])[-1]["release_id"])')
curl -fsSL -o mariadb.tgz "https://archive.mariadb.org/mariadb-$VERSION/source/mariadb-$VERSION.tar.gz"
rm -rf "mariadb-$VERSION" && tar xzf mariadb.tgz
DEST="$WORK/mariadb-$SERIES"; rm -rf "$DEST"
cmake -S "mariadb-$VERSION" -B mariadb-build -DCMAKE_BUILD_TYPE=RelWithDebInfo -DCMAKE_INSTALL_PREFIX="$DEST" \
  -DWITH_SSL=bundled -DWITH_PCRE=bundled -DWITH_ZLIB=bundled -DWITH_UNIT_TESTS=OFF -DPLUGIN_TOKUDB=NO -DPLUGIN_MROONGA=NO \
  -DPLUGIN_SPIDER=NO -DPLUGIN_OQGRAPH=NO -DPLUGIN_ROCKSDB=NO -DPLUGIN_CONNECT=NO -DPLUGIN_S3=NO -DWITH_EMBEDDED_SERVER=OFF \
  -DINSTALL_LAYOUT=STANDALONE -DCMAKE_OSX_ARCHITECTURES=arm64
cmake --build mariadb-build -j"$(sysctl -n hw.ncpu)"
cmake --install mariadb-build
rm -rf "$DEST/mysql-test" "$DEST/sql-bench"
echo "$VERSION" > "$DEST/VERSION"
pack mariadb "$SERIES" "$DEST"
