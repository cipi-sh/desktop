# Laravel Go

`cipi-local laravel-go` creates [Laravel Go](../guide/laravel-go.md) sites and
controls how Cipi serves them: whether Cipi runs the app's dev server for you, and what the site's port,
setup and Go look like. Cipi runs it by default for every detected site, so
`off` is only needed to run the app yourself.

## Synopsis

```sh
cipi-local laravel-go new <NAME> [--path DIR] [--database sqlite|postgres|mysql] [--secure]
cipi-local laravel-go on <SITE>
cipi-local laravel-go off <SITE>
cipi-local laravel-go status <SITE>
```

| Command | Description |
| --- | --- |
| `cipi-local laravel-go new <NAME>` | Create a new Laravel Go app with the official Laravel CLI and serve it. See [Create a site](#create-a-site). |
| `cipi-local laravel-go on <SITE>` | Add the site's `laravel-go` process back, which runs `npm install` when `node_modules` is missing and then `SERVER_HOST=127.0.0.1 SERVER_PORT=<port> npm run dev` in the site folder on the first request. Also brings an active `APP_URL=` in the site's `.env` in step. |
| `cipi-local laravel-go off <SITE>` | Remove the `laravel-go` process (stopping it) and keep it off across rescans and restarts. Run the app yourself afterwards. |
| `cipi-local laravel-go status <SITE>` | Show the site's port, whether Cipi runs the app, the manual command, a line when Go is missing, too old or can't be checked, and a warning when `bootstrap/app.go` has no `m.Proxies` line. |

`on` replaces an existing `laravel-go` process with the current port. `off` on a
site without the process succeeds and changes nothing.

```sh
$ cipi-local laravel-go status shop
shop: Laravel Go app on 127.0.0.1:8101
Go needs attention: Go 1.26.1 installed at /usr/local/go/bin/go, needs 1.27 or newer. Run `cipi-local install tool go`, or click Install Go on the Go card in Cipi's Tooling; Cipi's Go goes ahead of it on the PATH.

Cipi runs `npm run dev` on the first request (process laravel-go), after a one-time `npm install` when node_modules is missing. Run it yourself instead: cipi-local laravel-go off shop

warning: bootstrap/app.go doesn't set m.Proxies, so the app ignores Cipi's X-Forwarded-* headers and builds http:// URLs on HTTPS. Add inside the Middleware func:
  m.Proxies = []string{"127.0.0.1", "::1"}
```

`status` runs the same Go check Cipi runs before starting the process; see
[Go 1.27](../guide/laravel-go.md#go-127) for every message.

`--json` prints the daemon's reply: `on` and `off` reply `{"type":"ok"}`, and
`status` replies

```json
{
  "type": "laravel_go_status",
  "status": {
    "site": "shop",
    "port": 8101,
    "managed": true,
    "manual_command": "SERVER_HOST=127.0.0.1 SERVER_PORT=8101 npm run dev",
    "trust_proxies_hint": "m.Proxies = []string{\"127.0.0.1\", \"::1\"}",
    "go_problem": "Go 1.26.1 installed at /usr/local/go/bin/go, needs 1.27 or newer. ..."
  }
}
```

`trust_proxies_hint` is left out when `bootstrap/app.go` sets `m.Proxies` or
cannot be read, and `go_problem` when Go is fine.

## Create a site

`cipi-local laravel-go new <NAME>` runs `laravel new <NAME> --go` in the target
folder, wires the app to the chosen database, runs `laravel migrate`, and
registers the site. It prints the job's log as it runs. `<NAME>` is the app and
site name: a letter, then letters, digits or `-`; it is lowercased, so `Shop`
creates `shop`. It needs Go 1.27 or newer and, once one is installed, Laravel
CLI 0.5.0 or newer; the latest Laravel CLI is downloaded on first use.

| Option | Default | Description |
| --- | --- | --- |
| `--path <DIR>` | the current directory | The folder to create the project in. A parked folder serves it automatically; any other folder links it. |
| `--database <DB>` | `sqlite` | `sqlite`, `postgres` or `mysql`. `postgres` and `mysql` install and start Cipi's service when needed and create a database named after the site. `sqlite` and `mysql` switch the driver in `bootstrap/app.go` and run `go mod tidy`. |
| `--secure` | off | Serve the new site over HTTPS. |

```sh
$ cipi-local laravel-go new storefront --path ~/Sites --database mysql
Creating storefront in /Users/me/Sites
$ laravel new storefront --go
...
$ go mod tidy
...
$ laravel migrate --no-interaction
...
serving http://storefront.test
```

`--json` prints one object, `{"state", "log", "error"}`, when the job ends, and
the same shape when the name is invalid or the folder can't be resolved. The
command exits `0` when the site is created, `1` when the job fails or is
cancelled, and `2` when the name is invalid or the folder can't be resolved.

Ctrl-C asks Cipi to cancel the create and keeps following it. Cancelled before
`laravel migrate` has finished, the create stops and the new folder and any
database it created are removed (exit `1`). Once migrating has finished the
cancel is too late: Cipi still registers the site and sets `APP_URL`, and the
command exits `0`. A second Ctrl-C stops waiting (exit `130`); the create
carries on in the background either way.

## Errors

| Situation | Error |
| --- | --- |
| The site does not exist or is not a Laravel Go site | `not_found` - "`<site>` is not a Laravel Go site". |
| `on` while another process of the site already waits on its port | `invalid_path` - "process `<name>` already waits on port `<port>`; remove it or rename it back to laravel-go". |
| An invalid site name | Usage error (exit code `2`), before contacting the daemon. |
| `new` with a name that doesn't start with a letter, or uses characters other than letters, digits and `-` | Usage error (exit code `2`), before contacting the daemon: "Laravel Go app names must start with a letter ...". |
| `new` with Go missing | "Go isn't installed. Laravel Go needs Go 1.27 or newer: click Install Go in New site or on the Go card in Tooling, or run `cipi-local install tool go`." |
| `new` with Go older than 1.27 | "Go `<version>` installed, needs 1.27 or newer: ..." naming Update Go (Cipi's Go) or Install Go (your own Go) and `cipi-local install tool go`. An unknown Go version or an unreadable login `PATH` is refused the same way. |
| `new` with a Laravel CLI older than 0.5.0 | "Laravel CLI `<version>` installed, needs 0.5.0 or newer for Laravel Go: click Update Laravel CLI in New site, or run `cipi-local install tool laravel-cli` (or use Update on the Laravel CLI row in Cipi's Tooling once it shows an update)." |
| `new` with `postgres`/`mysql` when a database with the site's name already exists | The database error; nothing is created. |
| `new` with a name a site already uses, or a non-empty target folder | "a site named ... already exists" or "... already exists and is not empty". |

## See also

- [Laravel Go guide](../guide/laravel-go.md) - detection, the port, Go 1.27 and `APP_URL`.
- [Processes](processes.md) - `cipi-local processes logs <SITE> laravel-go` for the build output.
- [Tooling](tooling.md) - `cipi-local install tool go` and `cipi-local install tool laravel-cli`.
- [Configuration Reference](../configuration.md#laravel_go) - the `[laravel_go]` table.
