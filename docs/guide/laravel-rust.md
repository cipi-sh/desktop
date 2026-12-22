# Laravel Rust

Laravel Rust apps are not PHP: each one
runs its own HTTP server. Cipi still gives them a `.test` domain, HTTPS, extra
domains, response headers, sharing and LAN access. It forwards the site's
requests to the app on a local port instead of to PHP-FPM, and can start the app
for you when you open the site.

## Create a new Laravel Rust site

Cipi can create a new Laravel Rust app for you with the official Laravel CLI
(`laravel new <name> --rust`), set up its database, register it and serve it
straight away. There is nothing to run afterwards: the first visit builds and
starts the app (see [Running the app](#running-the-app)).

### What you need

- **Rust 1.99 or newer, through rustup.** Cipi checks before it creates
  anything and stops with a message when Rust is missing, too old, or rustup has
  no usable toolchain. Install or update it from the rustup row in
  [Tooling](tooling.md), or run `cipi-local install tool rustup`, which runs
  `rustup update stable` when rustup is already there. Cipi uses rustup's own `rustc` in `~/.cargo/bin`, even
  when a Homebrew or distro Rust comes earlier on your `PATH`.
- **A C toolchain** to build the app: on macOS the Xcode Command Line Tools
  (`xcode-select --install`), on Linux a C linker (`cc`, for example from
  `build-essential`) plus `curl` and `tar`.
- **Node.** Cipi installs it when it's missing.
- **The Laravel CLI.** Cipi downloads it into its own data folder on first use.
  It is not added to your `PATH`, and a Composer-installed `laravel` is left
  alone.

### In the desktop app

1. On the **Sites** page, click **New site** and pick the **Laravel** tile.
   Type the **Project name**: it must start with a letter and use only letters,
   digits and `-`. Then choose **Rust** under **Language**. There is no PHP
   picker, since the app runs its own server. Choose the **Location** and whether to serve it over **HTTPS**, then
   **Next: Options**.

   

   If rustup is missing, a **Missing tools** step offers to install it first.
   When rustup is there but Rust is older than 1.99, the row says which version
   you have and offers **Update Rust**, which runs `rustup update stable`
   (**Install missing tools** does the same). The CLI equivalent is
   `cipi-local install tool rustup`. If your default toolchain is pinned or a nightly,
   updating stable doesn't change it: the row then tells you to run
   `rustup default stable`.

2. **Options** asks only for the **Database**. The **What Cipi will do** strip
   shows the commands the job runs. Click **Create site**.

   

3. The progress view ticks off each phase with the latest output under the
   running one. **Scaffolding** downloads the starter app, runs `npm install`
   and compiles it, so the first create can take several minutes. You can close
   the dialog: creating carries on in the background.

   

4. When it's done the dialog shows the site's address with **Open in editor**,
   **Finder** and **Open site**.

   

### From the CLI

```sh
cipi-local laravel-rust new orders
cipi-local laravel-rust new storefront --path ~/Sites --database postgres --secure
```

The app is created in the current directory unless `--path` names another
folder; `--database` picks the database and `--secure` serves it over HTTPS. The
command follows the job's output until it finishes. See
[`cipi-local laravel-rust new`](../cli/laravel-rust.md#create-a-site).

### The database

The **database** is **SQLite** by default: a file inside the project, nothing to
run. **PostgreSQL** and **MySQL** use Cipi's own service, installing and
starting it when needed, and create a database named after the site (hyphens
become underscores). Cipi switches the app's `laravel-rust` Cargo feature and
the `DB_CONNECTION` and `DATABASE_URL` lines in `.env` to match, then runs
`laravel migrate` so the first page works.

### What happens

| Phase | What Cipi does |
| --- | --- |
| Preflight | Checks the name and folder, checks Rust, installs Node if needed and fetches the Laravel CLI. Nothing is created yet. |
| Provisioning database | PostgreSQL and MySQL only: starts the service and creates the database. |
| Scaffolding | Runs `laravel new <name> --rust`: downloads the starter, runs `npm install`, compiles it and generates `APP_KEY`. |
| Configuring | Switches the Cargo feature and `.env` to the chosen database. |
| Migrating | Runs `laravel migrate`. |
| Registering with Cipi | Serves the folder as a site. It is detected as Laravel Rust, gets its port and the `laravel-rust` process, and `APP_URL` is set to its address. |

Building and migrating get up to an hour, for slow first compiles. If a step
up to and including migrating fails or is cancelled, Cipi removes the new folder
and drops a database it created. Once migrating has finished, a cancel is too
late: Cipi still registers the site and sets `APP_URL`, and keeps the folder and
database. Cipi refuses to create into a folder that already has
files in it. An existing empty folder is replaced: it is removed before the
Laravel CLI recreates it, and is not put back if the create fails. The Laravel
CLI may keep a small update check cache in `~/.laravel/`.

With the CLI, Ctrl-C cancels the create the same way: before migrating has
finished, Cipi stops the build, removes the new folder and drops a database it
created; after that the create completes as normal. Press Ctrl-C again to stop
waiting.

## Detection

A parked or linked folder is a Laravel Rust site when its `Cargo.toml` lists
`laravel-rust` under `[dependencies]`. Cipi labels the site **Laravel Rust** in
the desktop app and `laravel-rust` in the PHP column of `cipi-local sites`, and never
serves it with PHP. A new folder in a parked directory is picked up as soon as it
appears; a linked site, or a parked site Cipi already knows, is re-detected on the
next site change, rescan or daemon restart.

A renamed dependency (`framework = { package = "laravel-rust", ... }`) counts
too. A dependency declared only through `[workspace.dependencies]` is not
detected.

In the desktop app, select the site on the **Sites** page. The inspector shows the
framework as **Laravel Rust** and hides the PHP-only settings. Its **Laravel Rust**
card shows the address Cipi forwards to, the **Run with Cipi** switch, and a
warning when the app doesn't trust Cipi's proxy yet (see
[Trusting Cipi's proxy headers](#trusting-cipis-proxy-headers)).

## The port

Each Laravel Rust site gets its own loopback port from the range `8100`-`8999`.
Cipi picks a port that is free and that no other Cipi setting (services, mail,
web, DNS or LAN setup ports, or a local proxy target) uses, saves it in its config, and keeps it: the
site gets the same port after a restart. Every request to the site's domains,
over HTTP or HTTPS, is forwarded to `127.0.0.1:<port>` (or `[::1]:<port>` when
the app listens only on IPv6) with its `Host` header
intact, `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` added, and
WebSocket upgrades passed through.

See the port with:

```sh
cipi-local laravel-rust status my-app
```

## Running the app

### Cipi runs it for you

There is nothing to set up. When Cipi first detects a Laravel Rust site it adds a
[site process](site-processes.md) named `laravel-rust` that runs

```sh
[ -d node_modules ] || npm install && SERVER_HOST=127.0.0.1 SERVER_PORT=<port> npm run dev
```

in the site folder on the first request, so a fresh clone gets its `npm install`
once and an installed one starts straight away. Cipi shows the loading page while
the app builds and starts, keeps it running while you use the site, and stops it
after 30 idle minutes (or the global idle timeout when that is longer), since a
cold restart can mean a slow `cargo build`. A per-site idle timeout set on the
site's **Processes** card wins over both.

To run the app yourself instead, turn it off:

```sh
cipi-local laravel-rust off my-app
```

or switch off **Run with Cipi** in the site's **Laravel Rust** card in the desktop
app. Cipi remembers the choice: the process is not added back on a rescan or
restart. Removing the site (unlinking it, or unparking its folder) forgets it, so
adding the site again turns the server back on. `cipi-local laravel-rust on my-app`
turns it back on.

### Run it yourself

While Cipi is not running it, `cipi-local laravel-rust status` and the desktop app show
the command to run in the site folder, with the site's port filled in:

```sh
SERVER_HOST=127.0.0.1 SERVER_PORT=8100 npm run dev
```

## The first build and rebuilds

A cold `cargo build` can take several minutes, so the managed `laravel-rust`
process gets up to 20 minutes to start listening on its port, instead of the
usual minute. Open **Show output** on the loading page to watch the build as it
happens. While the app is compiling, or restarting after you save a file,
nothing listens on the port. Cipi shows the self-refreshing loading page to a
browser in that gap, and a `503` with `Retry-After` to anything else, instead of
an error, and carries on to your page once the app is back.

The output panel follows the newest line as it arrives, unless you scroll up to
read something. It shows only on requests from this machine: a phone on your LAN
or a visitor to a shared link sees the loading page without it.

The loading page also appears when you run the app yourself and it is not
running. If it never goes away, check the build output:

```sh
cipi-local processes logs my-app laravel-rust
```

or **Logs** on the `laravel-rust` row of the site's **Processes** card.

## cargo and node

The process runs through your login shell like every site process. Cipi's
managed `node` and `npm` come first on `PATH`, then `~/.cargo/bin` (where rustup
installs `cargo`) when it exists, then your login `PATH`. So the app builds with
rustup's toolchain, the same one Cipi checks when creating an app, even when a
Homebrew or distro Rust comes earlier on your login `PATH`. Other site processes
keep `~/.cargo/bin` at the end. You can install rustup from the desktop app's
[Tooling](tooling.md) page.

## Trusting Cipi's proxy headers

The app only believes the `X-Forwarded-*` headers when it is told to trust the
proxy. Without that it builds `http://` links on an HTTPS site. When
`src/app.rs` has no `trust_proxies` call, `cipi-local laravel-rust status` and the
desktop app show a warning with the line to add to your middleware setup:

```rust
middleware.trust_proxies(["127.0.0.1", "::1"]);
```

Cipi never edits your source.

## APP_URL

When the site's `.env` has an active `APP_URL=` line, Cipi keeps it in step with
the site's address: Cipi first detecting the site, turning HTTPS on or off,
changing the primary domain, or turning **Run with Cipi** on rewrites it to
`https://my-app.test` (or the current scheme and domain). A commented-out or missing `APP_URL` is left alone.

## Good to know

- Renaming the `laravel-rust` process with `cipi-local processes edit` turns it into an
  ordinary process: it loses the 20-minute start allowance and the switch reads
  as off. `cipi-local laravel-rust on` then refuses while that process waits on the
  site's port; remove it or rename it back to `laravel-rust`.
- A process you named `laravel-rust` yourself is replaced by `on` and removed by
  `off`. Only the exact command Cipi writes gets the 20-minute start allowance.
- Route rules (`cipi-local route add`) are refused on a Laravel Rust site: its own server
  does all routing.
- The `laravel-rust` process is never written to a [project file](project-file.md)
  export, because its command contains this machine's port.
- PHP settings, Xdebug and Insights do not apply to Laravel Rust sites.

## See also

- [`cipi-local laravel-rust`](../cli/laravel-rust.md) - the command reference.
- [Create a new site](sites.md#create-a-new-site) - the New site dialog.
- [Site Processes](site-processes.md) - how on-demand processes start, wait and stop.
- [Configuration Reference](../configuration.md#laravel_rust) - the `[laravel_rust]` table.
