#!/usr/bin/env bash
# nginx <series> mainline (as nginx.org's packages on the server), with
# OpenSSL and PCRE2 compiled in: no library from Homebrew at run time.
source "$(dirname "$0")/common.sh"
SERIES="$1"
cd "$WORK"
VERSION=$(curl -fsSL https://nginx.org/download/ | grep -oE "nginx-$SERIES\.[0-9]+\.tar\.gz" | sed -E 's/nginx-(.*)\.tar\.gz/\1/' | sort -V | tail -1)
OPENSSL=3.5.4; PCRE=10.45
curl -fsSL -o nginx.tgz "https://nginx.org/download/nginx-$VERSION.tar.gz"
curl -fsSL -o openssl.tgz "https://github.com/openssl/openssl/releases/download/openssl-$OPENSSL/openssl-$OPENSSL.tar.gz"
curl -fsSL -o pcre.tgz "https://github.com/PCRE2Project/pcre2/releases/download/pcre2-$PCRE/pcre2-$PCRE.tar.gz"
rm -rf "nginx-$VERSION" "openssl-$OPENSSL" "pcre2-$PCRE"; tar xzf nginx.tgz; tar xzf openssl.tgz; tar xzf pcre.tgz
DEST="$WORK/nginx-$SERIES"; rm -rf "$DEST"
(cd "nginx-$VERSION" && ./configure --prefix="$DEST" --with-http_ssl_module --with-http_v2_module --with-http_realip_module \
  --with-http_gzip_static_module --with-http_stub_status_module --with-stream --with-stream_ssl_module \
  --with-openssl="../openssl-$OPENSSL" --with-pcre="../pcre2-$PCRE" --with-pcre-jit && make -j"$(sysctl -n hw.ncpu)" && make install)
echo "$VERSION" > "$DEST/VERSION"
pack nginx "$SERIES" "$DEST"
