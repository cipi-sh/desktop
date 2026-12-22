# Services

Cipi installs and supervises local database, cache, search, and S3 storage engines
as native, per-user processes - no Docker. Each service is identified by a short `id`:
`redis`, `mysql`, `mariadb`, `postgres`, `mongodb`, `meilisearch`, `versitygw`, or - per site -
`reverb:<site>` (see [Instances](#instances)). The [Services & Databases
guide](../guide/services.md) covers the model in depth; this page is the command
reference. For creating and managing the databases *inside* a SQL engine, see
[Databases](db.md); for the buckets inside S3 storage, see [S3 storage](s3.md).

> [!NOTE]
> **Redis is Valkey**
>
> The `redis` slot is served by **Valkey** (the BSD-licensed, wire-compatible fork).
> It is displayed as `Redis (Valkey)` and your clients are unaffected.

## Listing

| Command | Description |
| --- | --- |
| `cipi-local services` | List every known service: installed version, run state (running / stopped / failed), port, and whether it hosts databases. |
| `cipi-local service available` | List the versions installable from [Forjed's public releases](https://github.com/forjedio/yerd-services/releases) for your platform (MongoDB's come from MongoDB's own downloads feed), tagging any already installed. |

```sh
cipi-local services             # what's installed and running
cipi-local service available    # what you could install
```

## Installing & versioning

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local service install <SVC> <VERSION>` | Download and install a service build, then start and enable it. | `cipi-local service install redis 8` |
| `cipi-local service change-version <SVC> <VERSION>` | Switch an installed service to a different version. The data directory is kept, except across PostgreSQL majors and MongoDB release lines: each PostgreSQL major and each MongoDB release line (`8.0`, `8.2`) has its own, so a new one starts empty and the old one stays on disk for switching back (the CLI prints a note when a MongoDB switch crosses release lines). Engines can't open data written by a newer version, so don't downgrade MySQL, MariaDB or PostgreSQL. | `cipi-local service change-version postgres 16.2` |
| `cipi-local service uninstall <SVC> <VERSION> [--purge]` | Remove an installed version. Add `--purge` to also delete the engine's stored data (destructive); the purge is refused, with nothing changed, while another installed version still uses the same data directory. | `cipi-local service uninstall mysql 8.4 --purge` |

```sh
cipi-local service install redis 8           # install + start + enable
cipi-local service change-version redis 8.1  # upgrade in place, keep data
cipi-local service uninstall redis 8         # remove binaries, keep data
cipi-local service uninstall redis 8 --purge # remove binaries AND data
```

> [!WARNING]
> **`--purge` deletes data**
>
> Without `--purge`, uninstalling keeps the data directory so a later reinstall
> picks up where you left off. With `--purge` the engine's stored data is deleted -
> there is no undo. For `versitygw`, `--purge` also deletes the generated access
> keys, so a reinstall gets new ones. A purge is refused, with nothing changed,
> while another installed version of the service still uses the same data
> directory; uninstall that version first, or uninstall without `--purge`.
> Uninstalling an engine's last installed version also removes its settings
> (port, autostart, config overrides), and with `--purge` its logs and config
> files too.

> [!NOTE]
> **MongoDB comes from MongoDB, under the SSPL**
>
> `mongodb` installs MongoDB Community Server straight from MongoDB's servers;
> Cipi hosts nothing for it. `install`, `change-version` and `add --type mongodb`
> print a one-line SSPL licence notice to stderr before the download (stderr, so
> `--json` output stays clean). Only the current patch of each release line
> exists, and `install`, `change-version` and `add` take an exact version from
> `cipi-local service available` (a prefix such as `8` is not resolved on the CLI). To
> pin a release line in a project, use a `.cipi.toml` `[services]` table with
> `mongodb = "8"`, which resolves to the newest matching version. The install also
> puts `mongosh` on your PATH. See
> [MongoDB](../guide/services.md#mongodb) for build selection on Linux and the
> system libraries it needs.

> [!NOTE]
> **PostgreSQL has a `full` (PostGIS) variant**
>
> `postgres` publishes two builds per major: the lean base (`17`) and a PostGIS
> build (`17-full`). Install either by its label, e.g.
> `cipi-local service install postgres 17-full`. The two are separate installs that
> **share one data directory** (pinned to the numeric major), so `change-version`
> between them preserves your databases; see
> [PostgreSQL: base and PostGIS builds](../guide/services.md#postgresql-base-and-postgis-full-builds)
> for the extension lists, the shared-datadir behaviour, and the GPL posture of
> `full`.

## Lifecycle

| Command | Description |
| --- | --- |
| `cipi-local service start <SVC>` | Start the service now. |
| `cipi-local service stop <SVC>` | Stop the service now. Auto-start is unchanged, so an engine set to start with Cipi comes back on the next daemon start; `cipi-local service set-autostart <SVC> off` keeps it off. |
| `cipi-local service restart <SVC>` | Restart the running service. |

```sh
cipi-local service start postgres
cipi-local service stop postgres
cipi-local service restart postgres
```

## Configuration

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local service set-port <SVC> <PORT>` | Set the loopback port the service listens on. Applies on the next start/restart. | `cipi-local service set-port redis 6380` |
| `cipi-local service set <SVC> <KEY> <VALUE>` | Set a free-form config directive for the engine. Applies on the next start/restart. | `cipi-local service set mysql max_allowed_packet 256M` |
| `cipi-local service unset <SVC> <KEY>` | Remove a directive Cipi is overriding, so the engine's own default applies again. | `cipi-local service unset mysql max_allowed_packet` |
| `cipi-local service overrides <SVC>` | List the directives currently set for a service (`no overrides` when there are none). | `cipi-local service overrides mysql` |
| `cipi-local service logs <SVC> [--lines <N>]` | Print the tail of the service's log. `--lines` defaults to 100. | `cipi-local service logs mysql --lines 200` |

```sh
cipi-local service set-port redis 6380
cipi-local service logs mysql              # last 100 lines
cipi-local service logs mysql --lines 50
```

Default ports: Redis `6379`, MySQL / MariaDB `3306` (they share the port, so only
one can be enabled on it at a time), PostgreSQL `5432`, MongoDB `27017`, Meilisearch `7700`.

### Configuration overrides

`set` / `unset` / `overrides` manage free-form directives for the engine's *own*
config file - the way `cipi-local php ini` does for a PHP version. Cipi renders them
into a sidecar the engine reads after Cipi's own settings, so an override wins:

```sh
cipi-local service set mysql max_allowed_packet 256M
cipi-local service set mysql sql_mode STRICT_TRANS_TABLES,NO_ZERO_DATE
cipi-local service overrides mysql
#   max_allowed_packet = 256M
#   sql_mode = STRICT_TRANS_TABLES,NO_ZERO_DATE
cipi-local service unset mysql sql_mode
cipi-local service restart mysql           # overrides apply on the next start
```

Supported by the config-backed engines only: `mysql`, `mariadb`, `postgres`, and
`redis`. Meilisearch, MongoDB and Reverb are argv/env driven, so they answer
`does not support configuration overrides`.

Names and values are **shape-validated** client-side before connecting (and again
by the daemon), but not semantically: whether the engine accepts a directive is
the engine's business, and a bad one surfaces when the service next starts.
Directives Cipi manages through typed paths are refused with a pointer to the
right command - the port (use `cipi-local service set-port`), the data directory, the
socket, the pid file, logging (read it with `cipi-local service logs`), the
MySQL/MariaDB bootstrap `init-file`, the loopback binding, and the engines' own
`include` directives. The check folds case in every dialect, and `-`/`_` for
MySQL/MariaDB, so `Bind_Address` is refused just as `bind-address` is.

> [!WARNING]
> **Restart to apply**
>
> Like `set-port`, setting an override never restarts anything. Run
> `cipi-local service restart <SVC>` when you're ready for it to take effect. If the
> engine then refuses to start, the error carries the tail of its own log plus the
> path to the hand-edit file - see the
> [Services & Databases guide](../guide/services.md#getting-a-directive-wrong).

Hand edits that Cipi must never touch go in the service's `conf.d/50-local.<ext>`
file instead, which is created once and never rewritten. `cipi-local doctor` scans it
and warns about reserved or malformed lines. See
[Service configuration overrides](../guide/services.md#service-configuration-overrides)
for the two-file model, and the [Configuration
Reference](../configuration.md#servicesid) for how overrides are stored.

## Instances

The commands above address a service by its **wire id**. For an engine that only
ever has one instance, the id is just the type (`mysql`, `redis`). Per-site types
- Laravel Reverb today - can have one instance per site, and their ids carry the
site: `reverb:blog`.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local service add --type <TYPE> [--site <SITE>] [--port <PORT>] [--version <VERSION>] [--autostart on\|off]` | Add a new instance of a service type. | `cipi-local service add --type reverb --site blog` |
| `cipi-local service remove <SVC> [--purge]` | Remove a per-site instance. Add `--purge` to delete its stored state too. | `cipi-local service remove reverb:blog` |
| `cipi-local service set-autostart <SVC> on\|off` | Set whether the instance starts with Cipi. | `cipi-local service set-autostart redis off` |
| `cipi-local service set-site <SVC> <SITE>` | Re-link a per-site instance to a different site. | `cipi-local service set-site reverb:blog shop` |

```sh
cipi-local service add --type reverb --site blog     # reverb:blog, on the next free port
cipi-local service add --type postgres --version 17  # an engine instance, explicit version
cipi-local service set-autostart reverb:blog on
cipi-local service set-site reverb:blog shop         # becomes reverb:shop
cipi-local service remove reverb:blog --purge
```

- `--type` is a type id (`redis`, `mysql`, `mariadb`, `postgres`, `mongodb`,
  `meilisearch`, `versitygw`, `reverb`), not a wire id.
- `--site` is **required** for a per-site type, and must name a **linked Laravel**
  site (one with an `artisan` file). The instance runs against that site's PHP and
  document root, which is why `--version` doesn't apply to it.
- `--version` is required for a versioned type - `add` installs that version as
  part of the call.
- `--port` defaults to the next free loopback port at or above the type's default.
  An explicit port already reserved by another instance is refused.
- `--autostart` defaults per type: engines start with Cipi, per-site app servers
  do not.
- `remove` is for per-site instances. Removing an engine's *installed version* is
  [`cipi-local service uninstall`](#installing--versioning).

## See also

- [Services & Databases guide](../guide/services.md) - the supervision model and posture
- [Databases](db.md) - creating, dropping, backing up databases inside a SQL engine
- [S3 storage](s3.md) - managing the buckets inside `versitygw`
- [Configuration Reference](../configuration.md) - the `[services.<id>]` config tables
- cipi-services - the crate behind these commands
