# Configuration Reference

Cipi stores all of its persistent state in a single TOML file: `cipi.toml`. This page documents where that file lives, every field in the schema, the defaults, how schema versioning and migration work, and how saves stay safe. Everything here is grounded in the `cipi-config` crate.

> [!TIP]
> **You rarely edit this by hand**
>
> The daemon (`cipid`) owns `cipi.toml`. Day to day you change it through the [CLI](cli/README.md) or the [desktop app](guide/desktop-app.md), and the daemon rewrites the file atomically. Hand-editing works too - Cipi parses and re-validates the file on every load - but the CLI is the safer path.

> [!TIP]
> **Looking for `.cipi.toml`?**
>
> This page is about Cipi's own per-user `cipi.toml`. The `.cipi.toml` you commit inside a project (site name, PHP, services and more for `cipi-local init`) is documented in the [project file reference](project-file.md).

## Where the config file lives

The file is always named `cipi.toml` and sits in your per-OS, user-owned config directory:

| OS    | Config directory                          | Full path                                              |
| ----- | ----------------------------------------- | ------------------------------------------------------ |
| macOS | `~/Library/Application Support/sh.cipi.Cipi` | `~/Library/Application Support/sh.cipi.Cipi/cipi.toml` |
| Linux | `$XDG_CONFIG_HOME/cipi` (default `~/.config/cipi`) | `~/.config/cipi/cipi.toml`                       |

These paths come from `cipi-platform`'s directory resolver, which uses the `directories` crate with the qualifier `io` / `cipi-local` / `Cipi`. The directory is created on demand the first time the daemon saves; it is not guaranteed to exist before then.

The daemon resolves the path once at startup and falls back to `<config dir>/cipi.toml` unless an explicit path was passed on the `cipid serve` command line. If the file is absent, the daemon starts from the built-in defaults and writes the file on the first change.

> [!NOTE]
> **Config vs. data vs. runtime**
>
> `cipi.toml` is the only file in the *config* directory. Certificates live in the *data* directory, logs in the *cache* directory, and the IPC socket in the *runtime* directory. See Architecture and [The Daemon](guide/daemon.md) for the full layout.

## Top-level schema

Every field below maps one-to-one to a field in `schema.rs`. The on-disk shape always begins with the `version` line, followed by the scalar keys, then the sub-tables.

| Key         | TOML type            | Meaning                                                            | Default        |
| ----------- | -------------------- | ----------------------------------------------------------------- | -------------- |
| `version`   | integer              | On-disk schema version. **Mandatory**; written as `44` by this release. | `n/a (required)` |
| `tld`       | string               | TLD served by Cipi's resolver.                                    | `"test"`       |
| `dns_port`  | integer (u16)        | Loopback port for the embedded `.test` DNS responder.             | `1053`         |
| `update_channel` | string          | Self-update channel: `"stable"` or `"edge"`.                      | `"stable"`     |
| `symlink_protection` | boolean     | Refuse to serve assets/scripts reached via a symlink resolving outside a site's document root. | `true` |
| `mcp_enabled` | boolean            | Serve Cipi's tools to local AI agents over MCP (`cipi-local mcp`).       | `false`        |
| `lan_enabled` | boolean            | Expose `.test` sites to other devices on the LAN ([`cipi-local lan`](cli/lan.md)). | `false`   |
| `lan_setup_port` | integer (u16)   | Port for the LAN remote-device bootstrap endpoint.                 | `7073`         |
| `language`  | string               | Interface language. Cipi is in English: `"en"` is the only value. | `"en"` |
| `db_snapshot_keep` | integer (u32) | How many unnamed database snapshots to keep per database ([`cipi-local db snapshot keep`](cli/db.md)). Must be 1 or higher. | `10` |
| `ports`     | table                | HTTP / HTTPS listen ports.                                        | `80` / `443`   |
| `php`       | table                | PHP defaults, global ini settings, per-version overrides and pool settings. | see below |
| `parked`    | table                | Parked directory paths.                                           | empty          |
| `linked`    | array of tables      | Explicitly linked sites.                                          | empty          |
| `overrides` | array of tables      | Per-site overrides for **parked** sites.                          | empty          |
| `services`  | table                | Per-service `[services.<id>]` tables; only services whose `enabled` is on start on boot. | empty          |
| `mail`      | table                | Built-in mail-capture SMTP server.                                | on / `2525`    |
| `dumps`     | table                | Extension telemetry settings: the global capture switch, port and captured signals. | on / `2304`    |
| `tunnel`    | table                | Site sharing: Cloudflare named tunnels, share passwords, tunnel providers. | empty          |
| `groups`    | table                | User-defined site groups and per-site membership.                 | empty          |
| `domains`   | table                | Per-site and per-proxy domain sets (primary, aliases, subdomains, wildcards). | empty |
| `proxies`   | array of tables      | Whole-host reverse proxies (`reverb.test` → an upstream URL).      | empty          |
| `proxy_rules` | table              | Per-site path-prefix reverse-proxy rules.                         | empty          |
| `route_rules` | table              | Per-site path-prefix routing rules (prefix → a file inside the site). | empty       |
| `response_headers` | table         | Per-site and per-proxy custom response headers (name + value) added to every response. | empty       |
| `network`   | table                | Outbound HTTP proxy for Cipi's downloads and the tools it runs.   | system detection |
| `favourites` | table              | Sites starred in the desktop app.                                 | empty          |
| `added`     | table                | When each site was added, for the desktop app's Recently added list. | empty       |
| `insights`  | table                | Which sites Insights records, and the issue-detection thresholds. | every site / see below |
| `laravel_rust` | table             | Loopback ports of Laravel Rust sites.                             | empty          |
| `laravel_go` | table               | Loopback ports of Laravel Go sites.                               | empty          |
| `web_tools` | table                | Domains of the web tools Cipi serves itself (Adminer).            | empty          |
| `lan_ports` | table                | The own LAN port of each site opened with [`cipi-local lan open`](cli/lan.md). | empty     |

> [!WARNING]
> **Unknown keys are rejected**
>
> The parser uses `deny_unknown_fields` at every level. A typo'd or stray key (top-level, or inside `[ports]`, `[php]`, `[parked]`, a `[parked.claims."<docroot>"]` entry, `[mail]`, `[dumps]`, `[dumps.features]`, `[domains]`, a `[domains.linked.<name>]` / `[domains.parked."<docroot>"]` / `[domains.proxy.<name>]` entry, `[proxy_rules]`, `[route_rules]`, `[response_headers]`, `[network]`, `[favourites]`, `[added]`, `[insights]`, `[insights.thresholds]`, `[laravel_rust]`, `[laravel_go]`, `[web_tools]`, `[web_tools.adminer]`, `[lan_ports]`, a `[[proxies]]` entry, a `[services.<id>]` table, a `[[linked]]` entry, an `[[overrides]]` entry, or a `[[php.extensions.<version>]]` entry) is a hard parse error - the daemon will refuse to load the file rather than silently ignore it.
>
> The free-form maps are the exception, because their keys *are* the data. `[services.<id>.overrides]` (like `[php.directives."<version>"]`) takes arbitrary directive names, so `deny_unknown_fields` does not apply *inside* it - the keys are shape-checked instead, and a bad one is dropped rather than failing the load. It still applies to the enclosing `[services.<id>]` table.

### `version`

The schema version. This key is **required** - a missing `version` is a hard error (`MissingVersion`), and a non-integer or negative value is rejected (`NonIntegerVersion`). The current schema version is `44`, and Cipi always writes `version = 44`. Older `version = 1` through `version = 43` files are migrated forward automatically on load. See [Schema versioning](#schema-versioning-and-migration) below.

### `tld`

The top-level domain Cipi's resolver answers for, without a leading dot. The default is `test`, giving you `myapp.test`. The value is validated by `cipi-core`: whitespace is rejected, and a trailing dot is silently stripped (`"test."` becomes `"test"`). See [DNS & .test Domains](guide/dns.md).

To change it, use `sudo cipi-local tld set <name>` (or the desktop app's Settings) rather than editing the file: the command also moves the OS resolver over and rewrites the names Cipi stores. A new TLD must be a single label that is not a public TLD, `local`, `localhost`, `onion`, `invalid`, a number (`123`, `0x1f`) or an `xn--` label. See [Changing the TLD](guide/dns.md#changing-the-tld).

### `dns_port`

The loopback UDP/TCP port the embedded `.test` DNS responder binds to. The default is `1053`. A fixed (non-ephemeral) port keeps the resolver configuration installed by `cipi-local elevate resolver` valid across daemon restarts. A value of `0` means "ephemeral" and is intended for development and tests only - it is not durable across restarts.

> [!TIP]
> **Port already in use?**
>
> If another process holds `dns_port`, the daemon fails to bind and tells you to change `dns_port` in `cipi.toml` or free the port.

### `symlink_protection`

By default (`true`) the proxy refuses to serve a static asset - or resolve a script - reached through a symlink whose target resolves **outside** the requested site's own document root, answering with an explicit `403`. This is a safety guard: a symlink inside a site could otherwise point the server at arbitrary files elsewhere on the host.

Set it to `false` to allow those symlinks. The motivating case is a shared parent/child WordPress theme kept in its own directory beside your sites and symlinked into `wp-content/themes/`: with protection on, its assets 403; with protection off, they are served. The setting is global (all sites) and can be toggled from the desktop app under **Settings › Security**; the change takes effect immediately, without restarting the daemon.

> [!WARNING]
> **Off trusts every in-tree symlink**
>
> While off, a symlink is followed wherever it resolves, not only within the parked folder. Combined with a public tunnel (`cipi-tunnel`), that can expose files beyond a site's root. Leave it on unless you specifically need a cross-directory symlink like the shared-theme layout above.

### `mcp_enabled`

Whether `cipi-local mcp` serves Cipi's tools to local AI agents over the Model Context Protocol. Defaults to `false`: exposing Cipi to agents is an explicit opt-in, toggled from the desktop app under **Settings › MCP servers › Let agents run Cipi**.

The daemon runs no MCP server of its own - it stores this flag and reports it in its status. Each agent session runs a short-lived `cipi-local mcp` process that reads it, so turning it **on** reaches agent sessions already running (on their next tool call), while turning it **off** applies to sessions started afterwards. See the [AI Agents guide](guide/ai-agents.md).

> [!WARNING]
> **Not a security boundary**
>
> The flag gates tool *discovery*, not access. Any process running as your user can already talk to Cipi's daemon through its socket - that is how the `cipi-local` CLI works - so turning this off does not isolate Cipi from local software.

### `language`

Cipi is in English, so `"en"` is the only value.

### `db_snapshot_keep`

How many unnamed [database snapshots](cli/db.md) to keep per database. After each successful `cipi-local db snapshot create`, the oldest unnamed snapshots of that database beyond this count are deleted; snapshots taken with a name are never pruned. One value applies to every database. Set it with `cipi-local db snapshot keep <count>` or from the desktop app's Databases card. The key is absent until set, which means `10`; `0` is rejected.

### `[ports]`

The HTTP and HTTPS listen ports for the proxy, plus the rootless ports the daemon falls back to when it can't bind the privileged ones.

| Key              | TOML type     | Meaning                                                                          | Default |
| ---------------- | ------------- | --------------------------------------------------------------------------------- | ------- |
| `http`           | integer (u16) | HTTP listen port.                                                                | `80`    |
| `https`          | integer (u16) | HTTPS listen port.                                                               | `443`   |
| `fallback_http`  | integer (u16) | Rootless HTTP port the daemon drops to when `http` can't bind without elevation. | `8080`  |
| `fallback_https` | integer (u16) | Rootless HTTPS port the daemon drops to when `https` can't bind without elevation. | `8443`  |

The default is the IANA well-known pair `80 / 443`. Binding these privileged ports may require elevation on macOS and Linux - see [Elevation & Privileges](guide/elevation.md). If you would rather avoid elevation, switch to the unprivileged fallback pair `8080 / 8443`:

```toml
[ports]
http = 8080
https = 8443
```

`fallback_http` and `fallback_https` are what the daemon binds instead of `http`/`https` when it starts in degraded mode - unable to acquire the privileged ports without elevation - so the proxy still comes up rather than failing to start. They're editable from the desktop app's Settings > Web ports card as well as by hand.

Validation rules (enforced by `Config::validate`): neither `http` nor `https` may be `0`, and they must differ (`HttpPortZero`, `HttpsPortZero`, `HttpHttpsPortsEqual`). Both fallback ports must be `>= 1024` - the fallback exists specifically to avoid needing elevation, so a privileged fallback is rejected (`FallbackPortPrivileged`) - and `fallback_http`/`fallback_https` must differ from each other (`FallbackPortsEqual`).

### `[php]`

PHP defaults applied across sites.

| Key                | TOML type | Meaning                                                      | Default |
| ------------------ | --------- | ------------------------------------------------------------ | ------- |
| `default`          | string    | Default PHP version for new sites (e.g. `"8.3"`).            | `"8.3"` |
| `settings`         | table     | Global PHP ini directives applied to every installed version's FPM pool. | empty   |
| `version_settings` | table     | Sparse per-version overrides of `settings`, keyed by PHP version. | empty   |
| `directives`       | table     | Free-form per-version ini directives, keyed by PHP version.  | empty   |
| `pool`             | table     | Per-version FPM pool settings, keyed by PHP version.         | empty   |
| `xdebug`           | table     | Per-version bundled Xdebug settings, keyed by PHP version.   | empty   |
| `extensions`       | table     | Custom `.so` extensions to load, keyed by PHP version.       | empty   |

`default` is a `MAJOR.MINOR` version string validated by `cipi-core`'s `PhpVersion`; an out-of-range minor or a non-numeric value is rejected. See [PHP Versions](guide/php-versions.md).

`[php.settings]` is a string-to-string map of PHP ini directives written into **every** installed version's FPM pool. An empty map means "use PHP's defaults" and the table is omitted from the file entirely. Only an allowlisted set of directives is accepted, and every value is validated as a security boundary (no control characters, none of the FPM/ini metacharacters `[ ] = ; #`, length ≤ 256 bytes). The supported directives are:

| Directive             | Value shape                                                   |
| --------------------- | ------------------------------------------------------------- |
| `memory_limit`        | byte size (`512M`); also accepts `-1` for unlimited           |
| `max_execution_time`  | non-negative integer                                          |
| `max_input_time`      | non-negative integer                                          |
| `max_file_uploads`    | non-negative integer                                          |
| `upload_max_filesize` | byte size (`64M`)                                             |
| `post_max_size`       | byte size (`64M`)                                             |
| `display_errors`      | boolean flag (`On` / `Off`, rendered as a `php_flag`)         |
| `error_reporting`     | integer or constant expression (e.g. `E_ALL & ~E_DEPRECATED`) |
| `ffi.enable`          | on/off; absent by default (PHP's `preload`). On renders `php_admin_value[ffi.enable] = true` into FPM pools only, never into legacy (< 8.2) pools |

```toml
[php.settings]
memory_limit = "512M"
max_execution_time = "300"
upload_max_filesize = "64M"
```

`ffi.enable` contains a dot, so its TOML key must be quoted: `"ffi.enable" = "On"`. Cipi writes it that way itself.

> [!WARNING]
> **Setting an unsupported directive fails the load**
>
> An unknown directive name or a malformed value makes the whole config invalid (`InvalidPhpSetting`). Stick to the table above.

`[php.version_settings."<version>"]` (schema v16) holds **per-version
overrides** of the same allowlisted settings, keyed by PHP version string. A
version's effective value is its override when present, else the global
`[php.settings]` value, else PHP's built-in default. Omitted entirely when no
overrides are set.

`[php.directives."<version>"]` (schema v18) holds **free-form ini directives**
per version - typically extension settings the allowlist doesn't cover
(`xdebug.mode`, `opcache.*`, …). Names must start with a letter or `_` and use
only letters, digits, `.`, `_`, `-`; values follow the same injection rules as
`[php.settings]` (no control characters or `[ ] = ; #`, ≤ 256 bytes).
Directives Cipi manages through typed paths are reserved: the eight allowlisted
settings, `extension` / `zend_extension`, and `openssl.cafile` / `curl.cainfo`.

`[php.pool."<version>"]` (schema v20) holds **FPM pool settings** for that
version's worker pool. The only key is `max_children`, the ceiling on
concurrent PHP workers, accepted between `1` and `1024` and defaulting to `16`
when absent. These are pool-block settings rather than ini directives, so they
apply to the FPM pool only and never reach the version's CLI `php.ini`. The
pool runs `ondemand`, so a higher ceiling costs nothing while idle. Because
`pm.*` names are reserved out of `[php.directives]`, this is the only place a
pool setting can be set.

```toml
[php.version_settings."8.3"]
memory_limit = "1G"

[php.directives."8.3"]
"xdebug.mode" = "debug"

[php.pool."8.3"]
max_children = "32"
```

> [!TIP]
> **These three tables load leniently**
>
> Unlike `[php.settings]`, a hand-edited invalid or reserved entry in
> `version_settings` / `directives` / `pool` never fails the load - it is silently
> dropped while valid siblings survive, so a bad edit can't stop the daemon.
> Setting values through the CLI/GUI still validates strictly. A malformed
> *version key* (e.g. `"eight"`) is still a hard error.

Manage these with [`cipi-local set php --only <version>`, `cipi-local php ini`, and `cipi-local php pool`](cli/php.md#custom-ini-directives) or the desktop app's **Per-version configuration** card.

`[php.xdebug."<version>"]` (schema v29) holds the settings of the
[bundled Xdebug](guide/xdebug.md) toggle for one installed version.

| Key       | TOML type       | Meaning                                                                 |
| --------- | --------------- | ----------------------------------------------------------------------- |
| `enabled` | bool            | Whether that version's FPM pool loads Xdebug.                          |
| `modes`   | array of string | The `xdebug.mode` list: any of `debug`, `develop`, `coverage`, `profile`, `trace`, `gcstats`. Must not be empty; `off` is not a mode. |
| `start`   | string          | `always` (`xdebug.start_with_request = yes`) or `trigger` (`= trigger`). |

```toml
[php.xdebug."8.4"]
enabled = true
modes = ["debug"]
start = "always"
```

An entry is written only when it differs from the default (off, `["debug"]`,
`always`), so turning Xdebug off with the default modes removes the version's
table, and an untouched config has no `[php.xdebug]` at all. Modes are stored
sorted and de-duplicated. Like the three tables above, the table loads
leniently: an entry with an unknown or empty mode list, an unknown or missing
`start`, a missing `modes`, or a [legacy](guide/php-versions.md#legacy-php-versions)
version key is silently dropped (a missing `enabled` reads as `false`). A
malformed version key, or a key other than these three inside an entry, is
still a hard error. Uninstalling a version removes its entry.

While a version's Xdebug is on, Cipi passes `xdebug.mode`,
`xdebug.start_with_request` and `opcache.jit` on the FPM command line, so any
free-form `[php.directives]` entry with one of those three names is **not
rendered** into that version's pool (it comes back when Xdebug is turned off).
Other `xdebug.*` directives, such as `xdebug.client_port` or `xdebug.idekey`,
still apply and override the managed values. Manage this table with
[`cipi-local xdebug`](cli/xdebug.md) or the Xdebug section of the desktop app's
**Per-version configuration** card.

`[php.extensions]` maps a **PHP version string** to an array of custom extensions to load into both that version's FPM pool and its CLI. It is written as an array-of-tables per version and omitted entirely when empty. Because a native `.so` is ABI-bound to a PHP minor, an entry only applies to the version it is keyed under.

| Field  | TOML type | Meaning                                                                 |
| ------ | --------- | ----------------------------------------------------------------------- |
| `name` | string    | Removal/display handle (defaults to the `.so` basename when added).     |
| `path` | string    | Absolute path to the `.so`. Validated as a security boundary: must be absolute, end in `.so`, and contain no control characters, NUL, `"`, or `$` (spaces are allowed - the rendered ini value is double-quoted, and `$` is rejected because PHP would interpolate `${VAR}` inside it). |
| `zend` | bool      | Load as a `zend_extension` rather than a plain `extension`.             |

```toml
[[php.extensions."8.5"]]
name = "scrypt"
path = "/opt/homebrew/lib/php/pecl/20250925/scrypt.so"
zend = false
```

Manage this with [`cipi-local php ext`](cli/php.md#custom-extensions) or the Extensions section of the desktop app's **Per-version configuration** card rather than editing by hand - the CLI/daemon **load-probe** each `.so` before saving. Names must be unique within a version; a duplicate or an invalid path makes the whole config invalid.

### `[parked]`

Directories you have "parked" - every immediate subdirectory becomes a site served under `<dirname>.<tld>`. See [Sites](guide/sites.md).

| Key     | TOML type        | Meaning                              | Default |
| ------- | ---------------- | ------------------------------------ | ------- |
| `paths` | array of strings | Parked directory paths.              | `[]`    |
| `claims` | table (`docroot → claim`) | Suffix-stripped names held by parked folders. Daemon-maintained. | empty |

Paths are stored **verbatim** as UTF-8 strings and are **not canonicalised** by the config layer - `"/srv/foo"` and `"/srv/foo/"` are distinct entries. They are kept in sorted order with no duplicates. An empty-string path is rejected (`ParkedPathEmpty`).

```toml
[parked]
paths = ["/Users/you/Sites", "/Users/you/work"]
```

`claims` is written by the daemon, not by hand. A folder named after a domain (`laravel.com`) is served under its stripped name (`laravel`), and each such folder gets a `[parked.claims."<docroot>"]` entry keyed by its byte-exact document root, with the `name` it holds and `url_synced` (`false` only while a site renamed on upgrade still waits for its one-time `WordPress`/`CodeIgniter` URL update). A claim keeps the name with that folder when another folder later wants it; the daemon adds and prunes entries after every scan. An entry with an invalid `name` is dropped at load. See [Sites](guide/sites.md#parking-a-directory).

```toml
[parked.claims."/Users/you/Sites/laravel.com"]
name = "laravel"
url_synced = true
```

### `[[linked]]`

Explicitly registered sites, each as its own array-of-tables entry. Order is preserved on round-trip.

| Key             | TOML type | Meaning                                            |
| --------------- | --------- | -------------------------------------------------- |
| `name`          | string    | Site name (the subdomain under your TLD).          |
| `document_root` | string    | Path to the site's project directory.              |
| `web_subpath`   | string    | Served web root, relative to `document_root`. Optional. |
| `php`           | string    | Pinned PHP version for this site (e.g. `"8.3"`). Optional: absent means the site follows `[php] default`. |
| `secure`        | boolean   | Whether HTTPS is enabled for this site.            |
| `kind`          | string    | `"linked"` or `"parked"`.                          |

`name`, `document_root`, `secure`, and `kind` are required per entry. `php` is written only for a pinned site (`cipi-local use <site> <version>`); `cipi-local link` leaves it out, and `cipi-local use <site> --default` removes it. `name`, `php`, and `kind` are validated by `cipi-core`; for example an invalid site name like `"FOO.BAR"` is rejected. Linked site names must be unique - a duplicate produces `DuplicateLinkedSite`.

`web_subpath` is the directory actually served, relative to `document_root` (e.g. `"public"` for Laravel; empty/absent means "serve the document root itself"). It is **optional and omitted from the file when empty**, so a site served from its project root has no `web_subpath` line. It must be a plain relative path - an absolute path or one containing `..` is rejected (`WebRootEscapes`) so a hand-edited value can never escape the project. Cipi normally sets this for you via framework detection; see [Web root](guide/sites.md#web-root-the-served-directory).

```toml
[[linked]]
name = "api"
document_root = "/Users/you/projects/api"
web_subpath = "public"
php = "8.3"
secure = true
kind = "linked"
```

### `[[overrides]]`

Per-site overrides for **parked** sites, each its own array-of-tables entry. A parked site is otherwise derived purely from a directory listing, so it has nowhere to persist a custom PHP version or HTTPS flag. Rather than promoting it to a linked site (which would change its kind), the daemon records the override here and re-applies it during the directory scan, leaving the site parked.

| Key        | TOML type | Meaning                                                       |
| ---------- | --------- | ------------------------------------------------------------- |
| `path`     | string    | The parked site's document-root path. **Required.**          |
| `php`      | string    | Pinned PHP version. Omit to inherit the global default.       |
| `secure`   | boolean   | Pinned HTTPS flag. Omit to inherit (off).                     |
| `web_root` | string    | Pinned web root, relative to `path`. Omit to auto-detect.     |
| `front_controller` | boolean | Pinned front-controller mode. Omit to auto-derive from detection. |

`php`, `secure`, `web_root`, and `front_controller` are all optional - omitting a key means "inherit" (or, for `web_root`/`front_controller`, "auto-derive on every scan"). An entry may pin one, several, or (uselessly) none. The serialiser skips omitted keys, so a partial override stays tidy on disk. Like `web_subpath` on a linked site, `web_root` must be a plain relative path inside the project (`WebRootEscapes` otherwise). Setting `web_root` is what `cipi-local root <parked-site> <path>` does; setting `front_controller` is what `cipi-local front-controller <parked-site> on|off` does.

`front_controller = true` funnels every request through the site-root `index.php` (the right behaviour for a single-front-controller framework such as Laravel or Symfony); `false` executes a named `.php` under the served root directly (classic multi-page PHP). When omitted, the mode is auto-derived: a framework served from a subdirectory (non-empty `web_root`/`web_subpath`) defaults to front-controller mode, while WordPress (any layout) and plain root-served sites default to direct execution. The same key is accepted inside a `[[linked]]` entry.

> [!WARNING]
> **Direct execution exposes every `.php` in the served root**
>
> With direct execution (the default for a plain root-served site), any real `.php` file under the served root is URL-executable - including a stray `phpinfo.php` or a leftover admin tool. If the site is exposed beyond loopback via a tunnel, those files are remotely reachable. Set `front_controller = true` (or point `web_root` at a clean public directory) to funnel everything through `index.php` instead.

```toml
# Pin PHP, HTTPS, and the served web root for one parked site...
[[overrides]]
path = "/Users/you/Sites/blog"
php = "8.4"
secure = true
web_root = "public"

# ...and only HTTPS for another (PHP and web root inherit / auto-detect).
[[overrides]]
path = "/Users/you/Sites/wiki"
secure = false
```

> [!WARNING]
> **`path` must match byte-for-byte**
>
> The `path` key is the parked site's document-root string, stored **byte-exact and never canonicalised** - it must match exactly the path the daemon's directory scan produces. Do not canonicalise, trim, or add a trailing slash by hand, or the override won't be applied. An empty `path` is rejected (`OverridePathEmpty`).

### `[services.<id>]`

Installed services, one table per engine, keyed by its `id`
(`mysql`, `mariadb`, `postgres`, `mongodb`, `redis`, `meilisearch`, or `versitygw`). An unknown service id fails
validation (`UnknownService`). See [Services & Databases](guide/services.md).

| Key         | TOML type      | Meaning                                            | Default |
| ----------- | -------------- | -------------------------------------------------- | ------- |
| `version`   | string         | Installed version this engine is pinned to.        | unset   |
| `port`      | integer (u16)  | Loopback port the engine listens on.               | unset   |
| `enabled`   | boolean        | Whether the daemon starts the service on boot (`cipi-local service set-autostart`). | `true` (`false` for per-site `[services."reverb:<site>"]`) |
| `overrides` | table          | Free-form engine config directives (see below).    | empty   |

`version` and `port` are omitted from the wire when unset; `enabled` always carries a value.

> [!TIP]
> `enabled` decides whether the daemon auto-starts the service on boot. `stop` leaves it unchanged; `cipi-local service set-autostart <id> off` keeps an engine off at boot but does not stop it if it is running. See [Services & Databases](guide/services.md#auto-start-on-boot).

```toml
[services.mysql]
version = "8.4"
port = 3306
enabled = true

[services.redis]
version = "8"
port = 6379
enabled = true
```

You normally manage these through the [`cipi-local service`](cli/services.md) commands rather than by hand.

`[services.<id>.overrides]` (schema v22) is a string-to-string map of **free-form
directives for the engine's own config file**. On every start Cipi renders them
into that service's `conf.d/10-cipi.<ext>` sidecar, which the Cipi-owned config
includes *after* its own settings - so an override wins over Cipi's default for
the same directive. Empty by default, and omitted from the file entirely when
empty. Setting one never restarts anything: it reaches the engine on the next
start/restart, exactly like `port`.

Only the config-backed engines accept overrides - `mysql`, `mariadb`,
`postgres`, and `redis`. Meilisearch, MongoDB and Reverb are argv/env driven, so
they have no config file to override and keep none.

Names must start with a letter or `_` and use only letters, digits, `.`, `_`,
`-`. Values are ≤ 512 bytes with no control characters, `;`, or `#` (and, outside
PostgreSQL, no quote characters - an unbalanced quote aborts the whole config
load). Validation is **shape only**: whether the engine accepts a directive is
the engine's business. Directives Cipi manages through typed paths are reserved -
the port, the data directory, the socket, the pid file, logging, the
MySQL/MariaDB bootstrap `init-file`, the loopback binding, and the engines' own
`include` directives. Matching is case-insensitive in every dialect, and the
MySQL family also folds `-` and `_`, so `Bind_Address` is refused just as
`bind-address` is.

```toml
[services.mysql.overrides]
max_allowed_packet = "256M"
max_connections = "500"
sql_mode = "STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE"

[services.redis.overrides]
maxmemory = "256mb"
maxmemory-policy = "allkeys-lru"
```

> [!TIP]
> **This table loads leniently**
>
> Like `[php.directives]`, a hand-edited invalid or reserved entry here never fails
> the load - it is silently dropped while its valid siblings survive, so a bad edit
> can't stop the daemon. An overrides table under a service that accepts none
> (`meilisearch`, `mongodb`, `versitygw`, `reverb:<site>`) is inert rather than fatal. Setting a value
> through the CLI or desktop app still validates strictly, and refuses a reserved
> directive with a hint naming the command that manages it.

Manage these with [`cipi-local service set` / `unset` / `overrides`](cli/services.md#configuration)
or the desktop app's **Override settings** dialog. Hand edits that must survive
untouched belong in the service's own `conf.d/50-local.<ext>` file rather than
here - see [Service configuration overrides](guide/services.md#service-configuration-overrides).

### `[mail]`

The built-in mail-capture SMTP server - a Herd-style sink that accepts mail on a loopback port and stores it for inspection in the desktop app. **Capture is on by default.**

| Key       | TOML type     | Meaning                                                | Default |
| --------- | ------------- | ------------------------------------------------------ | ------- |
| `enabled` | boolean       | Whether the daemon starts the capture server on boot.  | `true`  |
| `port`    | integer (u16) | Loopback port the capture server binds on `127.0.0.1`. | `2525`  |

When enabled the daemon binds `port` on `127.0.0.1`; a busy port is non-fatal - the daemon logs and runs with capture not listening. Validation rejects `port = 0` (`MailPortZero`).

Because the section's default (enabled, port `2525`) is the common case, the serialiser **omits `[mail]` entirely when it matches the default** - so a default file has no `[mail]` table at all. The table is written only once a value differs from the default.

```toml
[mail]
enabled = true
port = 2525
```

### `[dumps]`

Extension telemetry settings shared by [Insights](guide/laravel-dumps.md) and its Live feed. The dump server receives per-request telemetry frames from the `yerd-php-ext` extension; this section is the durable source of truth. **Enabled by default**: `enabled` is the global capture switch, and which sites are actually recorded is chosen per site in [`[insights]`](#insights).

| Key       | TOML type     | Meaning                                                              | Default |
| --------- | ------------- | ------------------------------------------------------------------- | ------- |
| `enabled` | boolean       | Global extension-capture switch. When `false`, no site sends the extension trace parameters, so only request timing is recorded. | `true`  |
| `port`    | integer (u16) | Loopback port the dump server listens on / the extension connects to. | `2304`  |
| `persist` | boolean       | When `false`, the buffer is cleared on each new request (latest-request view); `true` accumulates across requests. | `false` |
| `features`| table         | Per-feature capture toggles (see below).                            | empty   |

Validation rejects `port = 0` (`DumpsPortZero`).

`[dumps.features]` is a map of feature name → bool. The keys are `dumps`, `queries`, `jobs`, `views`, `requests`, `logs`, `cache`, and `http`. **An absent key means "on"** (except `http`, which defaults off), so the table only needs entries for features you have changed. An empty map is omitted from the file, and so is the whole `[dumps]` table when it matches the default (enabled, port `2304`, no overrides).

The daemon still writes a runtime `{state}/dumps/state.json` mirror for older extensions, but its `enabled` is always `false`: a current extension takes its instructions per request from the proxy, and an older one stays inert rather than capturing every site.

```toml
[dumps]
enabled = false   # only written when capture is switched off
port = 2304
persist = false

[dumps.features]
queries = false   # absent keys default to on; only the off ones need listing
```

### `[tunnel]`

Persisted state for [sharing sites](guide/sharing.md): Cloudflare named tunnels, share passwords and the [tunnel providers](guide/sharing.md#tunnel-providers). Everything is **empty or default by default** - the whole `[tunnel]` table is omitted from the file until you create a named tunnel, expose a site, set a share password, pick a default provider or configure ngrok. Quick-tunnel state is never persisted (it lives only in the running daemon).

| Key / sub-table  | Shape                     | Meaning                                                        |
| ---------------- | ------------------------- | ------------------------------------------------------------- |
| `default_provider` | `cloudflare` \| `ngrok` \| `zrok` | The provider new shares use. Default `cloudflare` (omitted from the file while it is). |
| `[tunnel.named]` | map `name → uuid`         | The named tunnels created on your Cloudflare account.         |
| `[tunnel.sites]` | map `site → hostname`     | Per-site public hostnames exposed through the named tunnel.   |
| `[tunnel.passwords]` | map `site → password` | Per-site share passwords (HTTP basic auth, any username) for every tunnel kind. |
| `[tunnel.ngrok]` | `authtoken`, `domain` (both optional strings) | The ngrok agent authtoken and an optional static domain as a bare hostname (`name.ngrok-free.app`). |

Validation rejects empty keys/values (`TunnelEntryEmpty`), a `[tunnel.sites]` hostname that isn't a plausible DNS name (`TunnelHostnameInvalid`), any key or UUID containing path- or YAML-unsafe characters (`TunnelKeyInvalid`), and a password that is empty, longer than 128 bytes, or contains a control character (`TunnelPasswordInvalid`). Passwords are stored as plain text in the `0600` config file and are never returned over IPC; set them with `cipi-local tunnel password` rather than by hand. A `[tunnel.ngrok]` authtoken must be 1-256 visible ASCII characters with no whitespace and not starting with `-` (`TunnelNgrokAuthtokenInvalid`), and its domain must be a plausible DNS name (`TunnelNgrokDomainInvalid`). The authtoken is plain text in the `0600` config file and only ever returned masked over IPC; set it with `cipi-local tunnel ngrok token` rather than by hand. The zrok account token is not stored here: zrok keeps it in its own environment under the data directory. The account certificate and per-tunnel credentials are **not** stored here - they live in a daemon-owned `0700` directory, never in the config file.

```toml
[tunnel]
default_provider = "ngrok"

[tunnel.named]
my-tunnel = "6ff42ae2-765d-4adf-8112-31c55c1551ef"

[tunnel.sites]
app = "app.example.com"

[tunnel.passwords]
app = "let-me-in"

[tunnel.ngrok]
authtoken = "2fXk..."
domain = "demo.ngrok-free.app"
```

While at least one `[tunnel.sites]` entry exists (and you are logged in with a tunnel created), the daemon starts the named tunnel on every launch. Clearing the last hostname stops it and keeps it off across restarts.

### `[groups]`

User-defined site groups for the desktop app's Sites view. Purely an organisational overlay - groups do not affect routing. Both fields are **empty by default**, so the whole `[groups]` table is omitted from the file until you create a group.

| Key       | TOML type        | Meaning                                                        |
| --------- | ----------------- | --------------------------------------------------------------- |
| `order`   | array of strings  | Group display names, in display order.                        |
| `members` | table (`site → group`) | Per-site group membership, keyed by site name.           |

Membership is keyed by **site name**, not document-root, so a group applies to parked and linked sites alike without touching either site's own record. A site absent from `members` is ungrouped: the GUI lists it in its parked folder's section, or under Linked. `Unallocated` is still reserved as a group name.

Validation rules (enforced by `Config::validate`): every name in `order` must be non-empty (`GroupNameEmpty`) and unique, ASCII-case-insensitively (`GroupDuplicate`); the name `Unallocated` is reserved in any casing and rejected (`GroupNameReserved`); and every `members` value must reference a group present in `order`, also folding case (`GroupMemberDangling`). Whether a keyed site still exists is not checked - parked sites are discovered from disk on each scan and have no config record to check against.

```toml
[groups]
order = ["Blog", "Shop"]

[groups.members]
api = "Blog"
```

### `[favourites]`

Sites starred in the desktop app. Purely an organisational overlay - favourites do not affect routing. **Empty by default**, so the whole `[favourites]` table is omitted from the file until you star a site.

| Key     | TOML type        | Meaning                                         |
| ------- | ---------------- | ----------------------------------------------- |
| `sites` | array of strings | Lowercased names of the favourite sites.        |

Like `[groups]` membership, entries are keyed by **site name** and are not checked against live sites, so a favourite for a site that has since been unlinked or unparked is simply ignored.

```toml
[favourites]
sites = ["blog"]
```

### `[added]`

When each site was added to Cipi, as Unix seconds. The desktop app's Overview uses it for the **Recently added** list; it does not affect routing. The daemon maintains it, so you never need to edit it: linking or creating a site records the time (linking a parked folder keeps its parked time), and a parked site is recorded the first time a scan finds it. **Empty by default**, so the whole `[added]` table is omitted from the file until something is recorded.

| Key                | TOML type                     | Meaning                                                                 |
| ------------------ | ----------------------------- | ----------------------------------------------------------------------- |
| `baseline_pending` | array of strings              | Parked roots whose existing sites are still to be recorded as undated. Set by the v33 → v34 migration; a root leaves once a scan finds a site under it. Omitted when empty. |
| `[added.linked]`   | table (`name → seconds`)      | Added times for **linked** sites, keyed by site name.                   |
| `[added.parked]`   | table (`docroot → seconds`)   | First-seen times for **parked** sites, keyed by byte-exact document root. |

A value of `0` means the site existed before Cipi recorded added times. It is shown as undated, and keeping the entry stops the site being stamped later. Upgrading to v34 records every parked site that is already served as `0`, so existing projects don't flood the Recently added list; existing linked sites simply have no entry.

Like `[domains]`, parked sites are keyed by document root, so renaming a folder gives the site a fresh time. An entry is dropped when its site is unlinked or no longer served, except while its parked folder is missing (an unmounted drive), so the time survives until it comes back. Unlinking a site that sits inside a parked folder carries its time over to the parked entry.

```toml
[added.linked]
blog = 1764100000

[added.parked]
"/Users/you/Sites/api" = 0
```

### `[insights]`

[Insights](guide/laravel-dumps.md) settings. **Every site is recorded by default**: the whole table is omitted until a site is left out or a threshold changes, and `[insights.thresholds]` is omitted while every threshold is at its default.

| Key     | TOML type        | Meaning                                                    |
| ------- | ---------------- | ---------------------------------------------------------- |
| `every` | boolean | Record every site. Default `true`, also for a file written by an older version. |
| `except` | array of strings | With `every = true`, the sites left out. Omitted when empty. |
| `sites` | array of strings | With `every = false`, the only sites recorded. Omitted when empty. |

Names are lowercased. Like `[favourites]`, entries are keyed by site name and not checked against live sites.

`[insights.thresholds]` tunes issue detection. Each key defaults independently, and a change applies to requests recorded afterwards.

| Key               | TOML type     | Meaning                                                              | Default |
| ----------------- | ------------- | ------------------------------------------------------------------- | ------- |
| `n_plus_one_min`  | integer (u32) | Repeats of one query shape from one call site that count as an N+1. | `5`     |
| `duplicate_min`   | integer (u32) | Identical queries (same SQL and bindings) that count as a duplicate. | `2`     |
| `slow_query_ms`   | integer (u32) | A query slower than this many milliseconds is slow.                  | `100`   |
| `large_read_rows` | integer (u32) | A read without `LIMIT` returning at least this many rows is a large read. | `1000` |
| `max_queries`     | integer (u32) | A request running more than this many queries is flagged.           | `50`    |

Validation rejects a threshold of `0`, and a `duplicate_min` below `2` (`InsightsThresholdInvalid`).

```toml
[insights]
except = ["blog"]

[insights.thresholds]
n_plus_one_min = 5
duplicate_min = 2
slow_query_ms = 250
large_read_rows = 1000
max_queries = 50
```

### `[domains]`

Domain customization for a site **or a whole-host proxy**: the primary (canonical) domain plus any additional aliases, subdomains, and wildcards it answers for. **Empty by default** - the whole `[domains]` table is omitted until you customise something with [`cipi-local domain`](cli/domains.md). An uncustomised site or proxy answers only its default apex `<name>.<tld>`; subdomains do **not** resolve implicitly.

The table is split by claimant class, the first two mirroring `[[overrides]]`:

| Key                | TOML type                 | Meaning                                                         |
| ------------------ | ------------------------- | --------------------------------------------------------------- |
| `[domains.linked]` | table (`name → delta`)    | Deltas for **linked** sites, keyed by site name.                |
| `[domains.parked]` | table (`docroot → delta`) | Deltas for **parked** sites, keyed by byte-exact document-root. |
| `[domains.proxy]`  | table (`name → delta`)    | Deltas for **whole-host proxies**, keyed by proxy name.         |

Keying linked by name and parked by document-root matches `[[overrides]]`, so routing survives a directory rename and a parked site keeps its domains without a config record of its own.

Each entry is a **delta** over the default apex, with three optional fields:

| Field        | TOML type        | Meaning                                                              |
| ------------ | ---------------- | -------------------------------------------------------------------- |
| `added`      | array of strings | Extra domains the site answers for (exact or single-label wildcard). |
| `suppressed` | array of strings | Default domains to drop (only ever the apex).                        |
| `primary`    | string           | The canonical domain (must be exact, never a wildcard).              |

Values are stored as **sub-parts** - the part left of the TLD, exactly as the router matches - not full FQDNs. Under TLD `test`, `corp.test` is stored as `corp`, `*.blog.test` as `*.blog`, and the apex `blog.test` as `blog`. A leftmost `*` is a single-label wildcard (`*.blog` matches `api.blog.test`, never `x.api.blog.test`).

`Config::validate` enforces only structural rules (no duplicate `added`; `added` and `suppressed` disjoint; `primary` not a wildcard). TLD membership, cross-site uniqueness, and "keep at least one exact domain" are enforced by the daemon, which alone can see parked sites on disk.

```toml
[domains.linked.blog]
added = ["corp", "*.blog"]
suppressed = ["blog"]
primary = "corp"

[domains.parked."/Users/me/Sites/shop"]
added = ["shop-staging"]
```

### `[[proxies]]`

Whole-host reverse proxies - a `<name>.<tld>` host forwarded wholesale to a
running service, with no PHP or document root. **Empty by default** (the array
is omitted from the file) until you add one with [`cipi-local proxy`](cli/proxies.md).
Order is preserved on round-trip.

| Field    | TOML type | Meaning                                                         |
| -------- | --------- | --------------------------------------------------------------- |
| `name`   | string    | One or more dot-separated DNS labels (`reverb`, `api.account`). `<name>.<tld>` is its **default** domain; [`[domains.proxy]`](#domains) can add more and, once another exact domain exists, replace or suppress the default. |
| `target` | string    | The upstream URL, `http://host:port` or `https://host:port`.    |
| `secure` | bool      | Whether the proxy is served over HTTPS (toggled by `cipi-local secure`). |

```toml
[[proxies]]
name = "reverb"
target = "http://127.0.0.1:8080"
secure = true
```

### `[proxy_rules]`

Per-site path-prefix proxy rules - a path on an existing site forwarded to a
service while every other path is served by PHP. **Empty by default** (the whole
table is omitted) until you add a rule. Split by site class exactly like
`[domains]`: linked rules key by site name, parked rules by byte-exact
document-root, so routing survives a directory rename.

| Key                    | TOML type                       | Meaning                                       |
| ---------------------- | ------------------------------- | --------------------------------------------- |
| `[proxy_rules.linked]` | table (`name → array of rules`) | Rules for **linked** sites, keyed by name.    |
| `[proxy_rules.parked]` | table (`docroot → array`)       | Rules for **parked** sites, keyed by docroot. |

Each rule is a `{ prefix, target }` table. Removing a site's last rule drops its
key entirely, so the file round-trips byte-identically.

```toml
[[proxy_rules.linked.myapp]]
prefix = "/app"
target = "http://127.0.0.1:8080"
```

`Config::validate` enforces the structural rules it can see (proxy names unique
among proxies and against linked sites; a site's rule prefixes unique; no target
pointing at a `.<tld>` host). Collisions with parked sites and the
loopback-on-own-port loop guard are enforced by the daemon, which alone knows
the actively bound ports and sees parked sites on disk.

### `[route_rules]`

Per-site path-prefix **routing** rules (schema v21) - URIs under a prefix that
match no real file are handled by a target *inside the site*. **Empty by
default** (the whole table is omitted) until you add a rule. Split by site class
exactly like `[proxy_rules]` and `[domains]`: linked rules key by site name,
parked rules by byte-exact document-root, so routing survives a directory
rename.

| Key                    | TOML type                       | Meaning                                       |
| ---------------------- | ------------------------------- | --------------------------------------------- |
| `[route_rules.linked]` | table (`name → array of rules`) | Rules for **linked** sites, keyed by name.    |
| `[route_rules.parked]` | table (`docroot → array`)       | Rules for **parked** sites, keyed by docroot. |

Each rule is a `{ prefix, target }` table, where `target` is a path **relative to
the site's served root**. Removing a site's last rule drops its key entirely, so
the file round-trips byte-identically.

```toml
# A legacy portal with a nested Yii/CodeIgniter API at /api
[[route_rules.linked.portal]]
prefix = "/api"
target = "api/index.php"

# A JavaScript SPA: history-API deep links serve the app shell
[[route_rules.linked.dashboard]]
prefix = "/"
target = "index.html"
```

A rule applies only when the request matched no real file - exactly nginx's
`try_files $uri $uri/ <target>`. A `.php` target runs as a nested front
controller and accepts every HTTP method; anything else is served as a static
document and answers only `GET`/`HEAD`. The `target` is validated as a **safe
relative path** at load, so a hand-edited absolute path or one containing `..` is
a hard parse error rather than a silent security hole.

> [!WARNING]
> **Not the same as `[proxy_rules]`**
>
> A proxy rule forwards to a separate running HTTP service; a routing rule resolves
> to a file inside the site's own tree. When a site has both on the same prefix,
> the proxy rule wins - it intercepts before PHP resolution runs at all.

Manage these with [`cipi-local route`](cli/routes.md), or **Routing rules…** in the
desktop app's site inspector. A site whose web root holds an `index.html`
and no `index.php` gets SPA routing automatically, with no rule stored here.

### `[response_headers]`

Per-site custom **response headers** (schema v25) and per-proxy ones (schema
v33) - each one is added to every response Cipi produces for the site or
whole-host proxy, replacing any same-named header. **Empty by default** (the
whole table is omitted) until you set a header. Site headers are split by site
class exactly like `[route_rules]`: linked headers key by site name, parked
headers by byte-exact document-root. Proxy headers key by proxy name.

| Key                         | TOML type                         | Meaning                                         |
| --------------------------- | --------------------------------- | ----------------------------------------------- |
| `[response_headers.linked]` | table (`name → array of headers`) | Headers for **linked** sites, keyed by name.    |
| `[response_headers.parked]` | table (`docroot → array`)         | Headers for **parked** sites, keyed by docroot. |
| `[response_headers.proxy]`  | table (`name → array of headers`) | Headers for **whole-host proxies**, keyed by proxy name. |

Each header is a `{ name, value }` table, kept in the order it was set. Removing
a site's last header drops its key entirely, so the file round-trips
byte-identically.

```toml
# CORS for a frontend on app.test calling the api site
[[response_headers.linked.api]]
name = "Access-Control-Allow-Origin"
value = "https://app.test"
```

Every entry is validated at load: the name must be a valid HTTP header name and
not one Cipi manages (`Connection`, `Keep-Alive`, `Transfer-Encoding`,
`Upgrade`, `TE`, `Trailer`, `Content-Length`, `Host`, or any `Proxy-*`), and the
value must be non-empty with no control characters. A hand-edited entry that
fails is a hard parse error, and two entries for one site sharing a name
(ignoring case) fail validation. A proxy key naming no configured proxy is
ignored, and removing a proxy drops its key.

Manage these with [`cipi-local header`](cli/headers.md), or the **Response headers** card
in the desktop app's site and proxy inspectors.

### `[site_processes]`

Per-site [process](guide/site-processes.md) definitions and overrides (schema
v36). **Omitted** until a site has a process or an override. Split by site class
like `[route_rules]`: linked sites key by name, parked sites by byte-exact
document root.

| Key | TOML type | Meaning |
| --- | --- | --- |
| `idle_timeout` | integer | The site's idle timeout in minutes, overriding `[site_process_defaults].idle_minutes`. Absent follows the default. |
| `wake_on_shared` | boolean | Whether share and LAN requests may start the site's processes, overriding the default. Absent follows the default. |
| `project_trust` | string | `sha256:<hex>` of the `.cipi.toml` `[[processes]]` block you last approved. Written by Cipi. |
| `[[...processes]]` | array of tables | The definitions, in order. Same keys as the [project file's `[[processes]]`](./project-file.md#processes): `name`, `command`, `cwd`, `kind`, `mode`, `ready`, `stop_signal`, `stop_grace`. Defaults are omitted. |

```toml
[site_processes.linked.acme-shop]
idle_timeout = 60

[[site_processes.linked.acme-shop.processes]]
name = "vite"
command = "npm run dev"
ready = { file = "public/hot" }

[[site_processes.linked.acme-shop.processes]]
name = "horizon"
command = "php artisan horizon"
stop_grace = 70
```

Definitions are validated at load (name, command, working directory and
readiness); one that fails is a hard parse error. Removing a site's
last process and override drops its key. Manage these with
[`cipi-local processes`](cli/processes.md) or the **Processes** card in the desktop app's
site inspector.

### `[site_process_defaults]`

The global defaults every site's processes use unless the site overrides them
(schema v36). **Omitted** while every value is built-in, and each key is written
only when it differs from its built-in value. Every number must be at least 1.

| Key | TOML type | Meaning | Built-in |
| --- | --- | --- | --- |
| `idle_minutes` | integer | Minutes without a request before `on_request` processes stop. | `15` |
| `hold_secs` | integer | Seconds a non-page request is held while processes start, before a `503`. | `30` |
| `failure_cooldown_secs` | integer | Seconds a failed start shows its error before the next request retries. | `10` |
| `run_timeout_secs` | integer | Seconds one `run` process may take. | `600` |
| `alive_secs` | integer | Seconds a daemon with no readiness check must stay up to count as ready. | `3` |
| `stop_grace_secs` | integer | Seconds between the stop signal and a forced kill. | `10` |
| `wake_on_shared` | boolean | Whether share and LAN requests may start processes. | `true` |
| `log_max_mb` | integer | MiB a process log may reach before it is rotated to `<name>.log.1`. | `10` |

```toml
[site_process_defaults]
idle_minutes = 30
stop_grace_secs = 20
```

Manage these with [`cipi-local processes defaults`](cli/processes.md#defaults) or the
**Site processes** card in the desktop app's Settings.

### `[laravel_rust]`

The loopback port of each [Laravel Rust](guide/laravel-rust.md) site (schema
v37). **Omitted** until Cipi detects a Laravel Rust site. Split by site class like
`[site_processes]`: linked sites key by name, parked sites by byte-exact document
root. Cipi assigns a port from `8100`-`8999` the first time it sees the site and
never changes it; requests to the site's domains are forwarded to
`127.0.0.1:<port>`. At the same time Cipi adds the site's managed `laravel-rust`
process to `[site_processes]`, so the app starts on the first request. A port
that is already here marks a site Cipi has seen, so removing that process
(`cipi-local laravel-rust off`) is not undone on the next scan.

```toml
# Laravel Rust app ports, assigned by Cipi.
[laravel_rust.linked]
my-app = 8100

[laravel_rust.parked]
"/Users/you/Sites/shop" = 8101
```

Ports must be non-zero and unique across both maps, and a linked key must name a
`[[linked]]` site; anything else fails validation. Entries are kept when a folder
is deleted, and linking, unlinking and unparking carry them along like
`[site_processes]`. Whether Cipi runs the app is not stored here: it is the
site's `laravel-rust` process in `[site_processes]`, managed with
[`cipi-local laravel-rust`](cli/laravel-rust.md).

### `[laravel_go]`

The loopback port of each [Laravel Go](guide/laravel-go.md) site (schema v38),
shaped exactly like `[laravel_rust]`. **Omitted** until Cipi detects a Laravel Go
site. Ports come from the same `8100`-`8999` pool and must be unique across both
tables. The matching managed process in `[site_processes]` is `laravel-go`,
managed with [`cipi-local laravel-go`](cli/laravel-go.md).

```toml
# Laravel Go app ports, assigned by Cipi.
[laravel_go.linked]
api = 8102

[laravel_go.parked]
"/Users/you/Sites/shop" = 8103
```

### `[web_tools]`

The web tools Cipi serves itself (schema v41). Today that is only
[Adminer](guide/tooling.md#adminer), served on `adminer.<tld>` once installed.
**Omitted** while no domain is set (an explicit `domain = "adminer"` is kept).

| Key                  | TOML type | Meaning                                                                 | Default     |
| -------------------- | --------- | ----------------------------------------------------------------------- | ----------- |
| `adminer.domain`     | string    | The domain Adminer answers on, without the TLD (`"db"` serves `db.test`). Never a wildcard. | `"adminer"` |

```toml
[web_tools.adminer]
domain = "db"
```

A wildcard domain is a hard load error (`WebToolWildcardDomain`). A site or
proxy that claims the same domain always wins; Adminer is reachable again as
soon as the claim goes away. Manage this with
[`cipi-local adminer domain`](cli/tooling.md#adminer) or **Change** on Adminer's row in
the desktop app's Tooling.

### `[lan_ports]`

The port each site [open on the LAN](cli/lan.md#opening-a-site-on-its-own-port)
is served on (schema v42), shaped like `[laravel_rust]`: linked sites by name,
parked sites by document root. **Omitted** while no site is open. Cipi picks the
first free port in `7400`-`7599` when you open a site and keeps it until you
close the site, so a bookmarked URL or scanned QR code stays valid.

```toml
# Sites served on their own LAN port, assigned by Cipi.
[lan_ports.linked]
shop = 7400

[lan_ports.parked]
"/Users/you/Sites/blog" = 7401
```

Ports must be 1024 or higher, unique, and not claimed by another setting (the
web and fallback ports, `dns_port`, `lan_setup_port`, `mail.port`,
`dumps.port`, a service's explicit `port`, `[laravel_rust]` and `[laravel_go]`). A linked key must name a `[[linked]]` site. Linking, unlinking
and unparking carry entries along. A port is only served while LAN mode
(`lan_enabled`) is on.

### `[network]`

The outbound HTTP proxy (schema v28) Cipi uses for its own downloads, update
checks, and the tools it runs. **Omitted** while it holds the defaults (system
detection, no manual URLs, no bypass entries). See the
[Outbound Proxy guide](guide/corporate-networks.md).

| Key           | TOML type        | Meaning                                                                 | Default    |
| ------------- | ---------------- | ----------------------------------------------------------------------- | ---------- |
| `mode`        | string           | `"system"` (detect), `"manual"` (use the URLs below) or `"off"` (direct). | `"system"` |
| `http_proxy`  | string           | Manual proxy for `http://` requests, e.g. `"http://user:pass@proxy.corp:3128"`. | absent |
| `https_proxy` | string           | Manual proxy for `https://` requests. Falls back to `http_proxy` when absent. | absent |
| `no_proxy`    | array of strings | Your bypass entries, stored normalised (`*.corp.com` becomes `.corp.com`, ports are dropped). Loopback and `.<tld>` are always bypassed and are not stored here. | `[]` |

```toml
[network]
mode = "manual"
http_proxy = "http://alice:s3cret@proxy.corp:3128"
no_proxy = [".corp.com", "10.0.0.0/8"]
```

URLs must be `http://` or `https://` with no path; a bad URL is a hard load
error that never echoes the URL. `mode = "manual"` with neither URL set fails
validation (`ManualProxyMissingUrl`). URLs are kept with their credentials, which
is one reason the file is written owner-only (see [Atomic saves](#atomic-saves)).
Manage this with [`cipi-local network proxy`](cli/network.md) or the **Network** card in
the desktop app's Settings.

## Schema versioning and migration

Every config file **must** carry a top-level `version = N` key - it is the single trigger for forward migration. The current schema version is `44`.

When the daemon loads a file, it routes on the version it finds:

```text
found  > CURRENT (44)   →  error (UnsupportedVersion) - a newer Cipi wrote this file
found == CURRENT (44)   →  parse directly
found  < CURRENT (44)   →  walk forward migration steps, then parse
```

A file written by a *newer* Cipi than you are running is refused rather than misread. Older files are migrated forward in place, one version at a time, before the normal parsing and validation run.

The on-disk schema version is deliberately decoupled from the IPC protocol version; the two evolve independently.

> [!WARNING]
> **Downgrades are refused, not misread**
>
> Because later versions changed shapes the parser checks strictly (keys *inside* `[[linked]]` / `[[overrides]]` in v2, and the whole `[services]` shape in v3), an older daemon reading a newer file would fail. The version routing turns that into a clean `UnsupportedVersion` error instead - there is no automatic backward migration, but it fails loudly rather than corrupting state. See Config Schema History for the exact manual edits to hand-downgrade a file version by version.

> [!TIP]
> **Forward-compatible by design**
>
> The parser tolerates older shapes: a v1 file written before `web_subpath`/`web_root` existed migrates to v2 and parses fine (the new fields default). New optional fields are added additively, so upgrades don't break your existing config.

## Node preferences

The optional `[node]` section stores the global default. `[node.sites]` stores
preferences for linked and parked projects, keyed by their canonical absolute
project root. The daemon saves exact installed releases when using `cipi-local node use`.

```toml
[node]
default = "24.2.0"

[node.sites]
"/srv/example" = "22.9.0"
```

A project `.nvmrc` or `.node-version` overrides its saved preference. Absent
preferences use the global default; an old single-version Node installation
remains the default until one is saved. Stored selectors must be numeric and
project keys absolute. A value may be a partial selector (`"22"` or `"22.9"`),
resolved to the highest matching installed release when used.

Uninstalling a release (the desktop app's Node page or `cipi-local node uninstall`)
clears any preference that resolves only to that release, and, while others
remain, refuses to remove a release when `default` would then resolve to nothing.
`cipi-local node unset --site <name>` removes one site's preference. `cipi-local uninstall tool
node` removes every release and clears both `default` and all of `[node.sites]`.
An Update replaces the older patches of that major: `default` and preferences
that would resolve only to a removed patch move to the new patch, other
selectors are kept. The first start after upgrading keeps only the newest
installed patch of each major, removing every older side-by-side patch, and
repoints `default` and preferences that named a removed patch to the kept one. A plain `cipi-local install tool node` sets
`default` only when none exists. See [Node resolution](cli/exec.md#node-resolution).

## Atomic saves

Saves are atomic. The daemon serialises the config, writes it to a temporary file in the same directory, then `rename`s it over `cipi.toml`. Because the temp file lives on the same filesystem as the destination, the rename is atomic on Unix - a reader never sees a half-written file, and a crash mid-save leaves the previous config intact. On failure the temp file is cleaned up automatically, so no orphan files are left behind.

On Unix the file is created with mode `0600` (owner read/write only): the daemon is the only intended writer. Intermediate parent directories are created as needed.

> [!NOTE]
> **Durability trade-off**
>
> Cipi does not `fsync` the file or its parent directory after a save. For a developer-only config file the portability cost outweighs the durability gain, so a loss under sudden power loss is accepted by design.

## A complete annotated example

This is a valid `cipi.toml` covering the core fields (see the sections above for the newer optional tables - `update_channel`, `[tunnel]`, `[groups]`, `[php.extensions]`, `[php.pool]`, `[domains]`, `[[proxies]]`, `[proxy_rules]`, `[route_rules]`, `[response_headers]`, `[services.<id>.overrides]`, `wp_auto_login` - omitted here for brevity):

```toml
# Schema version - mandatory, always written as 24 by this release.
version = 24

# TLD served by the resolver; sites resolve as <name>.test
tld = "test"

# Loopback port for the embedded .test DNS responder (default 1053).
dns_port = 1053

# Proxy listen ports. Defaults are 80 / 443 (may need elevation).
# Swap for the rootless 8080 / 8443 pair to avoid privileged binds.
[ports]
http = 80
https = 443

[php]
# Default PHP version applied to new sites.
default = "8.3"

# Global ini directives written into every installed version's FPM pool.
# Allowlisted directives only; values are validated as a security boundary.
[php.settings]
memory_limit = "512M"
upload_max_filesize = "64M"
post_max_size = "64M"

# Parked directories: each immediate subdirectory becomes a site.
# Paths are stored verbatim and are NOT canonicalised.
[parked]
paths = ["/Users/you/Sites"]

# Explicitly linked sites (order preserved). web_subpath is optional (the
# served web root relative to document_root; omitted when the root is served).
[[linked]]
name = "api"
document_root = "/Users/you/projects/api"
web_subpath = "public"
php = "8.3"
secure = true
kind = "linked"

# Per-site overrides for PARKED sites, keyed by exact document-root path.
# Omit php / secure / web_root to inherit / auto-detect. `path` must match the
# scan byte-for-byte.
[[overrides]]
path = "/Users/you/Sites/blog"
php = "8.4"
secure = true
web_root = "public"

# Installed services, one table per engine.
# Known ids: mysql, mariadb, postgres, mongodb, redis, meilisearch, versitygw. Usually managed via `cipi-local service`.
[services.redis]
version = "8"
port = 6379
enabled = true

# Built-in mail-capture SMTP server. ON by default - this table is written only
# when a value differs from the default (enabled, port 2525); a default config
# omits [mail] entirely. Shown here for completeness.
[mail]
enabled = true
port = 2525

# Extension telemetry. Capture is ON by default - omitted from a default file.
# When present, absent [dumps.features] keys take their defaults, so only
# changed features need listing.
[dumps]
enabled = true
port = 2304
persist = false

[dumps.features]
queries = false

# Insights. Omitted until a site is left out or a threshold changes.
[insights]
except = ["blog"]

[insights.thresholds]
n_plus_one_min = 5
duplicate_min = 2
slow_query_ms = 250
large_read_rows = 1000
max_queries = 50
```

## Related pages

- [Sites](guide/sites.md) - parking and linking explained
- [PHP Versions](guide/php-versions.md) - managing installed versions and per-site PHP
- [HTTPS & Certificates](guide/https.md) - what `secure` turns on
- [DNS & .test Domains](guide/dns.md) - how `tld` and `dns_port` are used
- [CLI Reference](cli/README.md) - the commands that edit this file for you
- cipi-config crate - the implementation behind this schema
