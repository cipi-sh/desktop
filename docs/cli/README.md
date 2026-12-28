# CLI Reference

The `cipi-local` command is a thin client that talks to the `cipid` daemon over a local IPC socket. Almost every subcommand maps to exactly one daemon request: `cipi-local` validates your arguments locally, sends the request, and renders the daemon's reply as either a human-readable block or machine-readable JSON.

This reference documents every command, subcommand, positional argument, and flag exactly as the CLI defines them. If a flag isn't listed here, it doesn't exist.

> [!TIP]
> `cipi-local --help` and `cipi-local <command> --help` always print the authoritative, version-matched usage for your installed build. This reference mirrors that surface and explains what each command does behind the scenes.

## Synopsis

```sh
cipi-local [--json] <COMMAND> [ARGS...]
```

### Global flags

| Flag | Description |
| --- | --- |
| `--json` | Emit machine-readable JSON instead of human-readable text. Available on every command except [`coverage`](coverage.md) and [`exec`](exec.md), which forward everything after them (including `--json`) to the tool they run. |
| `--help`, `-h` | Print help for the command. |
| `--version`, `-V` | Print the `cipi-local` version. |

`--json` is a global flag, so you can place it before or after the subcommand: `cipi-local --json status` and `cipi-local status --json` are equivalent. In JSON mode the entire daemon response is printed as pretty JSON; the process exit code still reflects success or failure (see [Exit codes](#exit-codes)).

The exceptions are the two passthrough commands. Anything after [`coverage`](coverage.md) - `--json` included - goes to PHP, and anything after [`exec`](exec.md)'s tool goes to that tool, so `cipi-local exec composer show --json` produces Composer's JSON rather than a daemon response. `cipi-local which --json` is *not* an exception: `which` runs nothing, so `--json` is `cipi-local`'s there.

> [!NOTE]
> `cipi-local` is the command-line front end. The daemon (`cipid`) does the real work: running the proxy, DNS responder, PHP-FPM pools, and certificate authority. See [The Daemon](../guide/daemon.md) for how it runs, and the IPC Protocol for the request/response wire format.

## Commands

| Group | Commands |
| --- | --- |
| [Sites](sites.md) | `sites`, `park`, `unpark`, `link`, `unlink`, `root` |
| [Init](init.md) | `init` (apply or create a project's `.cipi.toml`) |
| [Domains](domains.md) | `domain list`, `domain add`, `domain remove`, `domain primary`, `domain reset` |
| [Proxies](proxies.md) | `proxy add`, `proxy edit`, `proxy remove`, `proxy list` |
| [Routing rules](routes.md) | `route add`, `route remove`, `route list` |
| [Response headers](headers.md) | `header set`, `header remove`, `header list` |
| [Processes](processes.md) | `processes list`, `add`, `edit`, `remove`, `start`, `stop`, `restart`, `logs`, `settings`, `defaults` |
| [Laravel Rust](laravel-rust.md) | `laravel-rust new`, `laravel-rust on`, `laravel-rust off`, `laravel-rust status` |
| [Laravel Go](laravel-go.md) | `laravel-go new`, `laravel-go on`, `laravel-go off`, `laravel-go status` |
| [HTTPS](https.md) | `secure`, `unsecure` |
| [PHP](php.md) | `use`, `install php`, `uninstall php`, `update php`, `restart php`, `list php`, `list parked`, `set php`, `unset php`, `php ext add`/`remove`/`list`, `php ini set`/`unset`/`list`, `php pool set`/`unset`/`list`, [`coverage`](coverage.md) |
| [Xdebug](xdebug.md) | `xdebug on`, `xdebug off`, `xdebug status`, plus the `phpdebug` / `php<version>debug` shims |
| [Exec and Which](exec.md) | `exec php`, `exec composer`, `which php` |
| [Tinker](tinker.md) | `tinker -e` |
| [Tooling](tooling.md) | `tools`, `install tool`, `uninstall tool`, `adminer open`, `adminer domain`, `path install`, `path uninstall`, `path print` |
| [Packages](packages.md) | `packages list`, `packages install`, `packages update`, `packages remove`, `packages run` |
| [Services](services.md) | `services`, `service available`, `service install`, `service change-version`, `service uninstall`, `service start`, `service stop`, `service restart`, `service set-port`, `service set`, `service unset`, `service overrides`, `service logs`, `service add`, `service remove`, `service set-autostart`, `service set-site` |
| [Databases](db.md) | `db list`, `db create`, `db drop`, `db backup`, `db restore`, `db import`, `db snapshot create`/`list`/`restore`/`delete`/`keep` |
| [S3 storage](s3.md) | `s3 buckets`, `s3 create-bucket`, `s3 drop-bucket`, `s3 bucket-stats`, `s3 creds` |
| [Mail](mail.md) | `mail list`, `mail show`, `mail clear` |
| [LAN sharing](lan.md) | `lan enable`, `lan disable`, `lan status`, `lan open`, `lan close`, `remote-setup` |
| [Network](network.md) | `network proxy status`, `network proxy set`, `network proxy system`, `network proxy off`, `network proxy test` |
| [Tunnel](tunnel.md) | `tunnel share`, `tunnel stop`, `tunnel status`, `tunnel login`, `tunnel create`, `tunnel delete`, `tunnel list`, `tunnel route`, `tunnel set-host`, `tunnel password`, `tunnel publish`, `tunnel unpublish` |
| [Diagnostics](diagnostics.md) | `ping`, `status`, `doctor`, `doctor fix` |
| [Elevation](elevation.md) | `elevate`, `unelevate`, `tld set`, `tld reset` |
| [Daemon control](daemon.md) | `restart daemon`, `daemon install`, `daemon start`, `daemon stop` |
| [Self-Update](update.md) | `update` (check/apply a Cipi self-update) |
| [Uninstall](uninstall.md) | `uninstall` (full self-uninstall), `uninstall php`, `uninstall tool` |

## Exit codes

`cipi-local` returns a meaningful process exit code so it composes cleanly in scripts and CI:

| Code | Meaning |
| --- | --- |
| `0` | Success. |
| `1` | The daemon returned an error response, or a `doctor` run had a `Fail`-severity finding. |
| `2` | Client-side usage error (bad site name, invalid domain, invalid PHP version, unknown/invalid PHP setting). |
| `69` | The daemon was unreachable (for non-`doctor` commands). |
| `74` | Other transport / I/O failure. |

For the `elevate`/`unelevate` path, additional codes can surface: `77` if not run as root, `69` if the daemon's facts can't be fetched, `74` if the helper/daemon sibling binaries can't be located, and `1` if any privileged step failed. `cipi-local tld` uses the same codes, plus `2` for an invalid TLD and `74` when the change's result needs checking; see [Changing the TLD](elevation.md#changing-the-tld).

```sh
# Use the exit code in a script
if cipi-local doctor; then
  echo "cipi-local is healthy"
else
  echo "cipi-local reported problems (exit $?)"
fi
```

## JSON output

Pass `--json` to get the raw daemon response as pretty-printed JSON, ideal for scripting or for the [desktop app](../guide/desktop-app.md) and other tooling:

```sh
cipi-local --json status
cipi-local --json list php --available
cipi-local --json sites
```

The exit code in JSON mode matches the human path exactly, including doctor's `Fail`-aware behaviour, so you can branch on the code and parse the body independently.

## See also

- [Sites](../guide/sites.md): parking vs. linking
- [PHP Versions](../guide/php-versions.md): installing, switching, and tuning PHP
- [Services & Databases](../guide/services.md): native MySQL · MariaDB · Postgres · Redis
- [HTTPS & Certificates](../guide/https.md): securing sites
- [Sharing Sites](../guide/sharing.md): publishing a site over a public URL via Cloudflare Tunnel
- [Elevation & Privileges](../guide/elevation.md): what `sudo cipi-local elevate` does
- [Configuration Reference](../configuration.md): config file keys and locations
- IPC Protocol: the request/response surface each command maps to
- Source: [`forjedio/cipi`](https://github.com/cipi-sh/desktop)
