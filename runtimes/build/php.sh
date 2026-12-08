#!/usr/bin/env bash
# PHP <series> for Apple silicon with static-php-cli: php (cli) and php-fpm,
# with the extensions Cipi installs on a server (PHP_EXTENSIONS in setup.sh:
# curl bcmath mbstring mysql sqlite3 pgsql memcached redis zip xml soap gd
# imagick intl) and what Laravel needs around them; xdebug built shared, loaded
# only by the debug pool.
source "$(dirname "$0")/common.sh"
SERIES="$1"
EXTS="bcmath,ctype,curl,dom,exif,fileinfo,filter,gd,iconv,imagick,intl,mbstring,memcached,mysqli,mysqlnd,opcache,openssl,pcntl,pdo,pdo_mysql,pdo_pgsql,pdo_sqlite,pgsql,phar,posix,redis,session,simplexml,soap,sockets,sodium,sqlite3,tokenizer,xml,xmlreader,xmlwriter,zip,zlib"
cd "$WORK"
[ -x spc ] || { curl -fsSL -o spc "https://dl.static-php.dev/v3/spc-bin/nightly/spc-macos-aarch64"; chmod +x spc; }
# 55 artifacts from a dozen hosts: one of them failing for a moment (a reset
# from download.osgeo.org, a GitHub API answer refused) must not sink the
# build. spc keeps what it already downloaded, so each attempt resumes.
# GITHUB_TOKEN, when set, authenticates spc's GitHub API calls: without it
# they share the runner's anonymous limit of 60 an hour.
for attempt in 1 2 3; do
  ./spc download --with-php="$SERIES" --for-extensions="$EXTS,xdebug" --prefer-pre-built --retry=5 && break
  [ "$attempt" = 3 ] && { echo "::error::spc download failed 3 times"; exit 1; }
  echo "spc download failed (attempt $attempt of 3), again in 30 s"; sleep 30
done
./spc build "$EXTS" --build-cli --build-fpm --build-shared=xdebug
DEST="$WORK/php-$SERIES"; rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/sbin" "$DEST/lib/extensions"
cp buildroot/bin/php "$DEST/bin/php"
cp buildroot/bin/php-fpm "$DEST/sbin/php-fpm"
cp buildroot/modules/xdebug.so "$DEST/lib/extensions/" 2>/dev/null || true
"$DEST/bin/php" -r 'echo PHP_VERSION;' > "$DEST/VERSION"
"$DEST/bin/php" -m > "$DEST/EXTENSIONS"
pack php "$SERIES" "$DEST"
