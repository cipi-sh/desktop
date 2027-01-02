# PHP

Cipi downloads prebuilt static PHP builds and runs an FPM pool per installed version. The [PHP Versions guide](../guide/php-versions.md) covers this in depth.

## Choosing the version

`use` sets the version of everything, of one site or of one terminal, and says which one runs here:

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local use` | Say which PHP `php` and `composer` run here, and why. | `cipi-local use` |
| `cipi-local use <VERSION>` | Set the **global** default: `php` outside your sites, and the sites with no version of their own. | `cipi-local use 8.5` |
| `cipi-local use <VERSION> --terminal` | Set the version of this terminal only, until it is closed (`-t` for short). | `cipi-local use 8.4 --terminal` |
| `cipi-local use --default --terminal` | Clear this terminal's version. | `cipi-local use --default --terminal` |
| `cipi-local use <SITE> <VERSION>` | Set the PHP version for a single named site; `.` is the site of the current folder. | `cipi-local use blog 8.3` |
| `cipi-local use <SITE> --default` | Clear a site's pin, so it follows the global default. | `cipi-local use blog --default` |

```sh
cipi-local use                   # which PHP runs here, and why
cipi-local use 8.5               # the global default
cipi-local use 8.4 --terminal    # only this terminal, from the next command
cipi-local use blog 8.3          # pin one site to 8.3
cipi-local use . 8.3             # the same, from its folder
```

The terminal's version wins over the site's, and the site's over the global default: see [Which PHP runs in your terminal](../guide/php-versions.md#which-php-runs-in-your-terminal). After each change `cipi-local` says which PHP now runs in the folder, and warns when the `php` of this terminal is another program's: [`cipi-local path install --first`](tooling.md#path-setup) puts Cipi's first.

`cipi-local use` exits `2` when the version chosen here isn't installed. With `--json` it prints:

| Field | |
| --- | --- |
| `version`, `path` | The version that runs here and its binary, `null` when none does |
| `source` | Why: `terminal`, `site` or `default` |
| `site` | The site, when `source` is `site` |
| `terminal`, `default` | The version of this terminal, if any, and the global default |
| `installed` | The installed versions, newest first |
| `php_on_path` | Whose `php` this terminal finds: `cipi`, `other` or `missing` |
| `php_on_path_file` | The other program's file, when it is `other` |
| `error` | What is wrong, only when no version can run |

> [!WARNING]
> **`cipi-local use` refuses a legacy version as the default**
>
> `cipi-local use <VERSION>` is refused for an out-of-support [legacy version](../guide/php-versions.md#legacy-php-versions)
> (7.4 / 8.0 / 8.1) - legacy versions can't be the global default. `cipi-local use <SITE> <VERSION>`
> still accepts one, pinning it to that site only, and so does `--terminal`.

## Managing installed versions

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local install php <VERSION> [--legacy]` | Install a PHP version (downloads a prebuilt static build). | `cipi-local install php 8.5` |
| `cipi-local uninstall php <VERSION>` | Uninstall a PHP version (removes its files; blocked if in use). | `cipi-local uninstall php 8.3` |
| `cipi-local update php [VERSION]` | Update a PHP version to the latest release. Omit the version to update every installed version. | `cipi-local update php` |
| `cipi-local restart php [VERSION]` | Restart a PHP FPM pool. Omit the version to restart every running pool. | `cipi-local restart php 8.5` |
| `cipi-local list php [--check] [--available]` | List installed PHP versions and the global default. | `cipi-local list php` |

```sh
cipi-local install php 8.5      # download + run an 8.5 FPM pool
cipi-local update php           # update all installed versions to latest
cipi-local update php 8.5       # update just 8.5
cipi-local restart php          # restart every running pool
cipi-local uninstall php 8.3    # remove 8.3 (refused if a site still uses it)
```

### The `--legacy` flag

`7.4`, `8.0`, and `8.1` are out-of-support [legacy versions](../guide/php-versions.md#legacy-php-versions)
served from a separate manifest. Installing one requires the explicit `--legacy` flag:

```sh
cipi-local install php 7.4 --legacy
```

Without `--legacy`, `cipi-local install php 7.4` prints an out-of-support warning and
refuses to install. `--legacy` is a no-op (accepted but unnecessary) for a
supported version.

### `cipi-local list php` flags

| Flag | Description |
| --- | --- |
| `--check` | Poll the distribution now to refresh "update available" status. Without it, status is served from the daemon's cache (no network). |
| `--available` | List the versions installable from the distribution instead, tagging ones already installed. **Takes precedence over `--check`.** |

```sh
cipi-local list php                 # installed versions, from cache (no network)
cipi-local list php --check         # installed versions, freshly checking for updates
cipi-local list php --available     # everything installable, tagging what you have
```

Installed versions are printed one per line; the current default is marked `(default)`, and any version with a newer release shows `update available: <installed> -> <latest>`. Each installed version then gets a `PHP <version>:` section listing its per-version overrides, custom ini directives, and its [FPM pool size](#fpm-pool-size) - the pool line always prints, showing `(default)` for a version you have not changed. If nothing is installed, `cipi-local list php` suggests `cipi-local install php <default>`.

`cipi-local list php --available` also prints a trailing **Legacy (out of support - no
coverage, no dumps, cannot be default)** section listing the installable
[legacy versions](../guide/php-versions.md#legacy-php-versions), tagging any
already installed - the section is omitted when there are none.

## Global PHP ini settings

`set` and `unset` manage global PHP ini defaults that are applied to **every** installed version. `set` writes a value; `unset` resets a setting back to PHP's built-in default (the wire convention is an empty value).

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local set php <SETTING> <VALUE> [--only <VERSION>]` | Set a PHP ini default. With `--only`, only that installed version is affected (a per-version override). | `cipi-local set php memory_limit 512M` |
| `cipi-local unset php <SETTING> [--only <VERSION>]` | Reset a setting to PHP's built-in value. With `--only`, only that version's override is removed (the global default applies again). | `cipi-local unset php memory_limit` |

```sh
cipi-local set php memory_limit 512M
cipi-local set php display_errors On
cipi-local unset php memory_limit
cipi-local set php memory_limit 1G --only 8.3    # only PHP 8.3 gets 1G
cipi-local unset php memory_limit --only 8.3     # 8.3 inherits the global value again
```

**Precedence:** a version's effective value is its `--only` override when set, else
the global value, else PHP's built-in default. Changing a per-version value
restarts **only** that version's pool; a global change restarts every running
pool. Per-version values survive uninstalling and reinstalling the version.

The setting name (and, for `set`, the value) is validated client-side before connecting, so a typo or an out-of-shape value is a clean usage error rather than a round-trip. The supported settings are:

| Setting | Shape |
| --- | --- |
| `memory_limit` | byte size (e.g. `512M`), or `-1` for unlimited |
| `max_execution_time` | integer |
| `max_input_time` | integer |
| `max_file_uploads` | integer |
| `upload_max_filesize` | byte size (e.g. `64M`) |
| `post_max_size` | byte size (e.g. `64M`) |
| `display_errors` | boolean flag (e.g. `On` / `Off`) |
| `error_reporting` | an `error_reporting` expression |
| `ffi.enable` | on/off (e.g. `on` / `off`); off by default. Web (FPM) only: `on` writes `php_admin_value[ffi.enable] = true` so FFI works in web requests (needed for php-vips); `off` or unset keeps PHP's `preload` default. The CLI already allows FFI. libvips is installed separately |

> [!TIP]
> The configured settings are echoed back by `cipi-local list php` under a `settings:` block, and each version's overrides, directives, and pool size follow in a `PHP <version>:` section, so you can confirm what's currently applied. See the [Configuration Reference](../configuration.md) for how these are stored and rendered into FPM config.

## Custom extensions

`cipi-local php ext` registers extra PHP extensions (`.so`) that the builds don't
ship. A registered extension loads into **both** the FPM (web) runtime and the CLI
for its version. Native extensions are ABI-bound to a PHP minor, so each is
registered under one version.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local php ext add <VERSION> <PATH> [--zend] [--name <NAME>]` | Register an extension for a version. | `cipi-local php ext add 8.5 /opt/php/pecl/scrypt.so` |
| `cipi-local php ext remove <VERSION> <NAME>` | Remove a registered extension by name. | `cipi-local php ext remove 8.5 scrypt` |
| `cipi-local php ext list` | List registered extensions, grouped by version. | `cipi-local php ext list` |

```sh
cipi-local php ext add 8.5 /opt/homebrew/lib/php/pecl/20250925/scrypt.so
cipi-local php ext add 8.5 /opt/php/ioncube_loader.so --zend --name ioncube
cipi-local php ext list
cipi-local php ext remove 8.5 scrypt
```

- `VERSION` is a `major.minor` (e.g. `8.5`) and must be installed.
- `PATH` must be an absolute path ending in `.so`, with no control characters,
  NUL, `"`, or `$` (spaces are allowed). It is validated client-side before
  connecting, so a bad path is a clean usage error rather than a round-trip.
- `--zend` loads it as a `zend_extension` (opcache-style) rather than a
  plain `extension`.
- `--name` sets the removal/display handle; it defaults to the `.so` basename.

On `add`, the daemon **load-probes** the `.so` against that version's PHP and
rejects it if it can't load (wrong-version build, missing dependency, or a Zend
extension registered without `--zend`), so a bad extension is a clear error rather
than a broken pool. `add`/`remove` restart that version's running FPM pool.

> [!TIP]
> **Xdebug is built in**
>
> You don't need to register Xdebug yourself: Cipi ships it for PHP 8.2 to 8.5 and
> turns it on per version with [`cipi-local xdebug on`](xdebug.md). While a version's
> managed Xdebug is on, `add` refuses an `xdebug.so` for that version, and
> `cipi-local xdebug on` refuses while a hand-registered Xdebug is loaded, so it is
> never loaded twice. See [Debugging with Xdebug](../guide/xdebug.md).
`cipi-local php ext list` tags any extension whose `.so` is missing on disk with
`(missing!)`. See the [Configuration Reference](../configuration.md#php) for how the
registry is stored.

## Custom ini directives

`cipi-local php ini` sets free-form ini directives for **one** installed version - the
directives Cipi's typed allowlist doesn't cover, typically extension settings
like `apc.shm_size` or `opcache.jit_buffer_size`. They apply to that version's
FPM (web) pool and its CLI.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local php ini set <VERSION> <NAME> <VALUE>` | Set a directive for one installed version. | `cipi-local php ini set 8.3 apc.shm_size 128M` |
| `cipi-local php ini unset <VERSION> <NAME>` | Remove a directive. | `cipi-local php ini unset 8.3 apc.shm_size` |
| `cipi-local php ini list` | List per-version overrides, directives, and pool sizes (same output as `cipi-local list php`). | `cipi-local php ini list` |

```sh
cipi-local php ext add 8.3 /opt/php/pecl/memcached.so         # 1. load the extension
cipi-local php ini set 8.3 memcached.sess_prefix my-app.      # 2. configure it
cipi-local php ini list
cipi-local php ini unset 8.3 memcached.sess_prefix
```

Names and values are **shape-validated** (no control characters or the ini
metacharacters `[ ] = ; #`), but not semantically: a well-formed directive PHP
doesn't recognise is simply ignored by PHP. Directives Cipi manages through
typed paths are refused with a pointer to the right command: the eight
[allowlisted settings](#global-php-ini-settings) (use `cipi-local set php`,
optionally with `--only`), `extension`/`zend_extension` (use `cipi-local php ext`),
and `openssl.cafile`/`curl.cainfo` (Cipi manages the CA bundle).

In the FPM pool config a directive renders as `php_value[name] = value`
(FPM coerces boolean-valued directives); in the version's CLI ini it renders as
a plain `name = value` line. Setting or removing a directive restarts only that
version's pool, and directives survive uninstalling and reinstalling the
version.

While a version's [managed Xdebug](xdebug.md) is on, the directives
`xdebug.mode`, `xdebug.start_with_request` and `opcache.jit` set here are not
rendered into that version's pool (Cipi sets them on the FPM command line).
Any other `xdebug.*` directive, such as `xdebug.client_port`, still applies and
overrides Cipi's value.

FPM's own pool-block settings (anything starting with `pm.`) are **not** ini
directives and are refused here with a pointer at
[`cipi-local php pool`](#fpm-pool-size).

## FPM pool size

`cipi-local php pool` sets how many PHP workers one installed version may run at
once. This is FPM's `pm.max_children`, and it applies to that version's web
(FPM) pool only - never its CLI.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local php pool set <VERSION> max_children <N>` | Set the worker ceiling for one installed version. | `cipi-local php pool set 8.4 max_children 32` |
| `cipi-local php pool unset <VERSION> max_children` | Reset the ceiling to the default of 16. | `cipi-local php pool unset 8.4 max_children` |
| `cipi-local php pool list` | List per-version overrides, directives, and pool sizes (same output as `cipi-local list php`). | `cipi-local php pool list` |

```sh
cipi-local php pool set 8.4 max_children 32
cipi-local php pool list
#   pm.max_children = 32  (overrides default 16)
cipi-local php pool unset 8.4 max_children
```

The default is **16** and the accepted range is **1 to 1024**. Cipi runs each
pool in FPM's `ondemand` mode, so workers are spawned as requests arrive rather
than preallocated: raising the ceiling costs nothing while the pool is idle.
An idle worker is kept for ten minutes before it exits, so pages reloaded during
a working session reuse a warm worker.
Raise it when requests start queueing behind long-running work - queue workers,
parallel test runs, or many open browser tabs against the same site.

Setting or resetting the ceiling restarts only that version's pool, and the
value survives uninstalling and reinstalling the version. In the desktop app
the same control lives in the **Per-version configuration** card, under **FPM
pool size**.

<a id="fpm-log"></a>

## FPM log
`cipi-local php logs` prints the tail of one version's FPM log. It holds what PHP
writes itself rather than what your app logs: fatal and parse errors,
"Allowed memory size exhausted", `max_execution_time` timeouts, warnings,
crashed workers, and FPM's own pool messages. It is the place to look when a
page returns a blank 500 and nothing shows up in your app's log. The app reads
it too, in [Observability ▸ Logs](../guide/observability.md#logs), and gives each
error to its site.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local php logs <VERSION> [-n N]` | Print the last `N` lines (default 100). | `cipi-local php logs 8.4 -n 50` |

The log covers the running daemon process: each fresh daemon start writes a
new file, so lines from an earlier run don't appear. `cipi-local restart daemon`
restarts in place and keeps writing to the same file. Lines come from the last
64 KiB of the file, so a large `-n` can print fewer lines than asked. A version
whose pool hasn't started yet prints `no log output`. In the desktop app, open a
PHP site's **···** menu and choose **PHP log** to follow the log for that site's
version live (Laravel Rust and Laravel Go sites don't have one).
