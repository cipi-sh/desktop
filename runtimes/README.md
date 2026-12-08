# Runtimes of the local environment

The binaries cipid installs on demand under `~/Library/Application Support/Cipi/runtimes/`, matched to a Cipi server on Ubuntu 24.04 — the "1:1" of the local environment:

| Runtime | Series | Built how | Like the server |
|---|---|---|---|
| PHP | 8.1–8.6 | static-php-cli: `php` and `php-fpm`, xdebug shared | ondrej/php with `PHP_EXTENSIONS` (+ what Laravel needs) |
| MariaDB | 11.4 | compiled from source (MariaDB has no macOS build), bundled SSL | MariaDB's repository, 11.4 |
| MySQL | 8.4 LTS | Oracle's macOS arm64 build | the MySQL flavor of Cipi |
| PostgreSQL | 16 | compiled, no OpenSSL/ICU | Ubuntu 24.04 |
| Valkey | 7.2 | compiled, no TLS | Ubuntu 24.04 universe |
| nginx | 1.29 mainline | compiled with OpenSSL and PCRE2 inside | nginx.org mainline |
| Node | 22 | Node's own build | Cipi's default major |

`manifest.json` here is bundled in the app. The **Runtimes** workflow (Actions → Runtimes → Run) builds the archives on Apple silicon and publishes them, with a `manifest.json` carrying versions and SHA-256, to the rolling `runtimes` release; cipid reads that one, and installs nothing whose checksum does not match.

Until the workflow has run once, the local environment says the runtimes are not published yet.

Build one by hand on a Mac: `OUT=$PWD/dist bash runtimes/build/php.sh 8.6`.
