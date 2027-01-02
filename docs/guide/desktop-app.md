# The desktop app

Everything Cipi does, in one window: your local environment, what you plan and write
about each project, your Cipi servers, your terminals, databases and passwords, your
repositories and pictures, and the small tools of every day.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/overview-dark.png">
  <img src="../screenshots/overview-light.png" alt="The Overview of Local: the sites, their PHP versions, and the services that run">
</picture>

The column on the left holds the **areas**, and each has its own pages beside it:

| Area | What is in it |
|---|---|
| **Local** | Your `.test` sites, PHP, Node, databases, mail and insights. This page is about it. |
| **AI Agent** | One assistant for all your projects: [AI Agent](ai-agent.md). |
| **Brief** | What a project should become, for you and for the assistants: [Brief](brief.md). |
| **Tasks** | The work of each project, done by you or by an assistant: [Tasks](tasks.md). |
| **Docs** | How each project works, committed with its code: [Docs](docs.md). |
| **Servers** | Your Cipi servers and the apps on them: [Servers](servers.md), and the [providers](providers.md) around them. |
| **SSH** | Terminals and files on any server: [SSH](ssh.md). |
| **Databases** | A client for the databases here and on your servers: [Databases](databases.md). |
| **API** | Requests, collections and checks, from the APIs of your sites: [API](api.md). |
| **Passwords** | Passwords, tokens, notes and one-time codes, in projects: [Vault](vault.md). |
| **Git** | Your repositories, and which server runs which branch: [Git](git.md). |
| **Images** | Edit pictures, remove a background, make them lighter: [Images](images.md). |
| **Security** | The problems of your sites, looked for all the time: [Security](security.md). |
| **Toolbox** | Checks of a site and of a project, and tools to convert, generate and try: [Toolbox](toolbox.md). |

Cipi reopens in the area you left. **⌘K** (`Ctrl+K`) finds anything in any of
them: a page, a site, a server, a password. **⌘⌥1** to **⌘⌥9**, and **⌘⌥0**
(`Ctrl+Alt`), go to the first ten.

Local is a client of [`cipid`](daemon.md), the background service, as is the
[`cipi-local`](../cli/README.md) command: what one changes, the other shows. The
other areas run in the app itself, so they work without the local environment. Not
installed yet? See [Getting started](getting-started.md).

## Local

Its pages are in the column beside the areas, which is always there: on a page of Local
nothing folds it away. The page of a site needs the width, so there the same pages are in
the menu **Local**, at the top, beside **Sites** and the name of the site. In the other
areas the button at the left of the title folds the column.
Lists show everything they have, in alphabetical order; versions and what happened in
time go from the newest.

Some pages carry a badge: how many sites you have, updates for PHP and Node,
unread mail, shared sites, open issues in Insights, and a dot on **Doctor** when
something needs fixing. The book icon at the top right of a page opens its guide.

### Overview

What is running, and what needs you. The strip at the top says whether Cipi is
serving, how many sites, and the state of the certificate authority, the `.test`
resolver, the DNS port and the web ports; a problem links to where it is fixed.
**Restart** and **Stop** ask first. **All sites** goes to [your sites](#sites). Below are your sites (**Pinned** and
**Recently added**), the runtimes and services, and what is new in your version.

Without the local environment, the page offers to set it up; if the service is
stopped, it offers to start it and shows why it did not.

### Settings

At the bottom of the left column. **Find a setting** at the top takes you to the one you
name; the search of every page (`⌘K`) does too.

- **Appearance and tools.** Light, dark or the system's; the menu bar icon; the style of the
  window's buttons; the editor that **Editor** buttons open; and the terminal commands on
  your `PATH`.
- **Startup.** Whether the service and the app start when you log in, whether the
  app starts hidden, and whether the service starts and stops with the app.
- **Accounts.** Claude Code, Codex and Cursor: their subscriptions and API keys.
- **MCP servers.** What those three can use in [every project](mcp-servers.md), and whether
  [agents outside Cipi](ai-agents.md) may run it.
- **Domains and ports.** Another ending than `.test` (see [Changing the TLD](dns.md#changing-the-tld)),
  and the ports of HTTP, HTTPS, DNS, mail and dumps. Saving the ports restarts the
  service. HTTP and HTTPS are locked while ports 80 and 443 are granted: revert
  that in [Doctor](#doctor) first.
- **Every site.** Symlink protection, and the defaults of
  [site processes](site-processes.md#global-defaults).
- **Network proxy.** The outbound proxy of downloads and tools. See
  [Corporate networks](corporate-networks.md).
- **About and updates.** Versions, updates and their channel, logs and diagnostics.

What belongs to one site is in the **Settings** of [its page](site-page.md#the-settings-of-the-site).

### PHP

Manages your installed [PHP versions](php-versions.md):

- **In your terminal** says whether a new terminal runs Cipi's `php` and `composer`, and puts them first when it doesn't. It shows [which version runs where](php-versions.md#which-php-runs-in-your-terminal), sets the default version, and has [Composer](tooling.md#composer) with its updates and versions.
- A list of your versions, newest first, after a **Shared defaults** row: each shows a Default or Legacy chip, its patch and live FPM pool state, **Xdebug on** when its pool loads Xdebug, and an update chip or a **customised** tag. On a narrower window it becomes a table (patch, FPM, memory (RSS), Xdebug and update columns) and a version's details open in a drawer.
- **Check for updates** re-checks for patch updates; a banner under the list then offers **Update** or **Update all**. Updates are notify-only.
- **Install PHP** (or **Install another version** at the end of the list) opens one list of installable versions, supported first and legacy below, with installed ones marked. Picking a legacy version asks you to confirm you understand it's out of support. Installs download a prebuilt static build; the progress dialog can be closed and the install carries on in the background.
- A version's inspector shows its status, **Make default** (not for legacy versions), **Restart pool** (only when the pool is running or failed) and a `···` menu with Update (only when available) and Uninstall.
- Its **Settings** grid overrides the shared defaults for that version (empty fields inherit; changed rows get a blue dot and **Reset to shared** blanks them), plus **FPM workers** (`pm.max_children`, 1-1024, default 16, web pool only; the pool is on-demand, so a higher ceiling costs nothing while idle) and **FFI in web requests** when the build includes FFI. **Save changes**, in a bar pinned to the bottom of the inspector, restarts that version's pool. See [Per-version configuration](php-versions.md#per-version-configuration) and [Pool size](php-versions.md#pool-size).
- **Extra extensions** registers extra `.so` extensions for the version (loaded into both FPM and the CLI): **Add extension** chooses the file, optionally names it and toggles Zend extension. Each is load-probed before saving, and any whose file has gone missing is flagged. **Other ini directives** edits free-form directives. See [Custom extensions](php-versions.md#custom-extensions).
- The **Xdebug** section turns the [bundled Xdebug](xdebug.md) on or off for the version (the switch applies immediately), and picks its modes and whether it starts on every request or only on a trigger (applied with **Apply**, which leaves the switch as it is). Turning the switch on while you have unapplied mode or start edits saves those edits with it, without pressing **Apply**; turning it off keeps them staged. The first enable can take a while as Cipi downloads and checks Xdebug; the daemon gives up after 90 seconds and changes nothing. While Xdebug is on, the **Other ini directives** card notes that the Xdebug section owns `xdebug.mode` and `xdebug.start_with_request` for the web pool and that `opcache.jit` is disabled. Versions without a published build show it as not available.
- The **Shared defaults** pane edits the global ini defaults applied to every version: `memory_limit`, `upload_max_filesize`, `post_max_size`, `max_execution_time`, `max_file_uploads`, `max_input_time`, `display_errors` and `error_reporting`. Leave a field blank to use PHP's built-in default. Its **FFI in web requests** switch sets `ffi.enable` for web requests (off by default; a hint appears when libvips isn't installed), and each version can override it when its build includes FFI. Saving restarts running pools to apply; **Restart all pools** restarts every running pool.

### Node

Manages your installed [Node.js versions](node.md):

- **Refresh** and **Install** sit in the page toolbar. The Installed versions table shows each release with chips (a star on the global default, its LTS codename, and Current or EOL once Install or Refresh has loaded the release index), how many sites use it, and any pending update. Each row's `⋯` menu offers Update, Make default, and Uninstall. Pending updates show as a count on the sidebar's Node item and as an **Update Node** item in the tray menu. Uninstall is disabled while other releases exist if the global default would then resolve to nothing (for example an exact default naming that release); its confirmation lists any site preferences it would clear.
- Beside the table (below it on narrow windows), **How a site picks its Node** shows the resolution order and **Sites not on the default** lists the sites resolving to another release, with the source (`.nvmrc`, `.node-version` or saved) and a red chip for any whose release isn't installed.
- Install opens a dialog with a dropdown of the release lines not yet installed, newest first, with LTS codenames and EOL badges (end-of-life majors only when **Show end-of-life versions** is on); it installs the chosen line's newest patch, or switch to typing an exact version. Installs stream a live log; **Hide** closes it while they keep running.
- Update installs the newest patch and replaces the old one, moving the global default and site preferences that named it to the new patch.
- A banner notes that bare `node`, `npm`, and `npx` always use the global default; run `cipi-local exec npm …` inside a project to use its version.

### Sites

The home base for [managing sites](sites.md). Polls the daemon every 5 seconds while running, so sites added or changed elsewhere show up without a manual refresh.

The toolbar has **Add existing**, a menu to park a folder, link one, bring sites from another tool or make a group, and **New site**, which opens one two-step dialog, **Project** then **Options**, for Laravel (PHP, Rust or Go), Symfony, WordPress, CakePHP, CodeIgniter or Slim, or links an **Existing folder**. It runs one create at a time: closing the dialog or leaving the page leaves it running (it shows in the sidebar footer and a notification announces the result), and reopening **New site** shows its progress. A name an existing site already uses is refused. See [Create a new site](sites.md#create-a-new-site).

An amber strip under the toolbar flags busy or unforwarded web ports and an untrusted local CA; its action opens the **Doctor** page, where one click runs the fix. See [HTTPS & Certificates](https.md).

The list is grouped: your [groups](sites.md#site-groups), then each parked folder (a folder's header can reveal or un-park it), then **Linked**. Each has all its sites, in alphabetical order, starred or not. Each row shows the `name.test` domain, its path, a `+N alias` count when it answers extra domains, a lock for HTTPS, and its PHP version (amber when it isn't the default; click it to pick another installed version, with the default labelled). **Filter chips** narrow the list by HTTPS, linked, framework or "not on the default PHP", and the filter field matches names, paths and **any** domain a site answers - typing `admin.` finds `codestash.test` when its only match is an added `admin.codestash.test`. With the list focused, ↑/↓ select, Return opens the site, ⌘E / Ctrl+E opens your editor, ⌘T / Ctrl+T a terminal, and ⌘C / Ctrl+C copies the URL; in the narrow table, Space or → opens the selected site's inspector. These keys ignore a selected site that a filter hides.

#### The site inspector

The selected site's details sit beside the list at the default window size, or slide in from the right as a drawer when you click a row in a [smaller window](#smaller-windows):

- **Actions.** **Open site**, a star that adds it to the Overview's favourites, the **Editor** button (macOS and Linux), **Terminal** (opens your terminal in the project directory) and **Finder** / **Files**, plus the site's URL with a copy button.
- **Environment.** PHP version; **Node** (**Default** or a release, a warning when a project file overrides the saved preference, an **Install Node X** button when the requested version isn't installed, and a tooltip reminding you to run `cipi-local exec node …` / `cipi-local exec npm …` in the project for the site's version); the **HTTPS** switch; **WordPress auto-login** with an admin picker on WordPress sites; the detected framework and how requests reach PHP; and whether the site is parked or linked.
- **Domains.** Every domain the site answers, each with **Make primary**, **Edit** and **Remove**. **Add domain** opens a dialog for new aliases, subdomains and wildcards, and **Reset to default** goes back to the apex only. See [Domains](../cli/domains.md).
- **Response headers.** Custom [response headers](../cli/headers.md) such as `Access-Control-Allow-Origin`, each with **Edit** and **Remove**; **Add header** opens a dialog.
- **Processes.** The site's [on-demand processes](site-processes.md) (`npm run dev`, Horizon, a queue worker) with their state, plus **Settings** (idle timeout and wake from shares and LAN), **Start all** and **Stop all**. Each row has **Restart** for a running daemon, **Start** / **Stop** for always and manual processes, **Logs**, **Edit** and **Remove**; **Add process** opens a dialog with presets for common commands.
- **Unpark folder…** (which stops serving every site in that parked folder) or, for a linked site, **Remove site…**, in a bar pinned to the bottom of the inspector, each with a confirmation. Your files are never deleted.

The **⋯** menu holds the rest: **Copy URL**; **Share publicly…** (a [Cloudflare Quick Tunnel](#share)); **Open on LAN…**, which gives the site its own [LAN port](#lan) and shows its address with a QR code; **Change web root…** (blank means auto-detect); **Move to group**, including **New group…**; **Routing rules…**, with the **Route through front controller** switch (on: everything funnels through `index.php`, as Laravel and Symfony want; off: named `.php` files execute directly) above the per-prefix [routing rules](../cli/routes.md) that carve exceptions out of that default; **PHP log**, a live tail of the FPM log for the site's PHP version (fatal errors, memory limits and timeouts that never reach Insights; see [`cipi-local php logs`](../cli/php.md#fpm-log)); **Editor**, the editor used for this site; **WP Admin** or **Insights** (opens the Insights page on that site); and **Unpark** or **Remove site…**.

The **Editor** submenu defaults to the Preferred editor set in [Settings](#settings), shown as `Use default (…)`; pick a specific editor to override it for that one site, and the choice is remembered.

### Tooling

Installs self-contained developer tools - Composer, Bun, pnpm, the Laravel installer, WP-CLI, cloudflared (used by [Share](#share)), the ngrok and zrok tunnel agents, and `cipi-cli` for your Cipi servers - onto your PATH alongside PHP, each managed by Cipi (install / update / uninstall) so they don't collide with system installs. Node.js isn't listed here: it has its own [Node](#node) page. See [Tooling](tooling.md).

### Suite

The packages of the Cipi suites, such as Larapilot, Partitura and the Cipi agent: which of your sites have each, and **Add to site** for the others. Below them, the apps you can host on a server of yours, such as Mario, Johnny and Hub, with **Connect** for those that have a connector in [Servers](servers.md). See [The Cipi suites](suite.md).

### Proxies

Puts a `.test` address in front of a service Cipi doesn't run itself. The list has two sections, matching the two shapes of [reverse proxy](proxies.md), and **All / Domains / Paths** chips to filter them:

- **Domains** - whole-domain proxies, `grafana.test` → an upstream URL. Selecting one opens its inspector: **Open** and **Copy URL**, a **Route** card with the upstream (its **Edit** button changes where the proxy points, keeping its domains and HTTPS) and an **HTTPS** switch, and a **Domains** card listing the proxy's primary, wildcard and alias domains. Its rows and **Add domain** manage the proxy's extra domains, subdomains and wildcards exactly as a site's do. A **Response headers** card adds custom [response headers](../cli/headers.md) such as `Access-Control-Allow-Origin` to everything the proxy serves, each with **Edit** and **Remove**. **Remove proxy…**, in a bar pinned to the bottom of the inspector, asks before it removes. Proxy names may be **dotted**, so a proxy's own address can be a subdomain (`api.account.test`).
- **Paths on sites** - one path on an existing site forwarded to a service (`myapp.test/app` → Reverb), keeping everything same-origin. Its inspector shows the upstream with an **Edit** button and, pinned at the bottom, **Remove path…**. A path a service owns (such as Reverb's `/app`) shows "Managed by" instead of **Edit**, since it follows the service's port. A path's HTTPS follows its site.

**New proxy** opens one dialog with two modes. **A whole domain** takes the name (the `.test` suffix is added for you), the upstream (`http://` is assumed when you leave the scheme off) and whether to serve it over HTTPS. **A path on a site** takes the site, the path prefix (starting with `/`) and the upstream. An upstream can't be edited in place: remove the proxy and add it again.

In a narrow window the list becomes a table (forwards to, extra domains, TLS) and the inspector slides in as a drawer when you click a row. See [Reverse Proxies](proxies.md).

### Services

The engines Cipi supervises - MySQL, PostgreSQL, MariaDB, MongoDB, Redis (Valkey), Meilisearch, and a Reverb instance per Laravel site - grouped as Databases, Cache & search and Per-site. **Add service** opens a one-step dialog (pick a tile, then the version or site, port, and Start with Cipi). Selecting a service opens its inspector: **Logs** (a live tail with Copy), Start / Restart / Stop when they apply, and a `···` menu with **Uninstall** (optionally deleting the stored data) or **Remove this instance**; a facts strip with the address and **Edit port**, the version and **Change** (or Reverb's site and **Open**; Change only moves SQL engines to newer versions, a new PostgreSQL major starts with an empty cluster, and a new MongoDB release line starts with an empty data directory), and the **Start with Cipi** switch. SQL engines get a **Databases** card (new, import, filter, hide Laravel test copies, and per-row back up / restore / snapshots / use in Connect / delete, with delete and restore confirmed in place; imports and snapshots show progress with Cancel). Every engine gets a **Connect a Laravel app** card with the `.env` block and **Copy for .env**. In a narrow window the list becomes a table and the inspector a drawer. See [Services & Databases](services.md).

The **Config overrides** card lists the engine's stored [configuration overrides](services.md#service-configuration-overrides) - free-form directives for its own config file, such as `max_allowed_packet` or `maxmemory-policy` - with **Add override** and a remove button per entry. Like Edit port, an override takes effect on the **next start or restart**, not immediately. The card only appears for the engines that have a config file to override; Meilisearch and Reverb are argv-driven, so they don't get it.

### Mail

The built-in SMTP **mail capture** server - point your app's mailer at `127.0.0.1` on the shown port and every outgoing email is captured for preview instead of being sent. The page is an inbox: the messages beside a reader with **Preview**, **Text** and **Headers** tabs, remote images blocked until you **Load** them (images from your `.test` sites always load), attachments and **Delete** (a table and a drawer in a narrow window). An **All apps** menu filters by sending app and the trash button clears the mailbox. The toolbar shows whether capture is running, **Setup** toggles capture, links to the port in Settings ▸ Application Ports and emits the Laravel `.env` mail keys (`MAIL_HOST`, `MAIL_PORT`, …) with editable From name/address, and the pop-out button opens the same inbox in the separate **Mails** window. Captured mail is tracked read/unread: the sidebar **Mail** item shows an unread-count pill (click it to open the Mails window), and opening a message marks it read. See [Mail Capture](mail.md).

### Insights

Per-site request performance and query problems. Each site you are recording or have paused gets a tab under the page header (favourites first; the bar scrolls when there are many). **+** adds a site and starts recording it, a tab's **×** stops recording it and closes the tab, and with nothing recorded the page points you to **Add a site**. The page header holds the **5m / 1h / 24h** range, **Pause** (stops recording the open site but keeps its tab and data; press again to resume), a trash button that clears the site's recorded data, and a sliders button for **Insights settings**: the five issue thresholds, the **Capture from the PHP extension** switch, the dump server address with **Change port** (Settings ▸ Application Ports), the captured signals, and the per-version extension status. Four tabs:

- **Overview** - KPI tiles (p50 and p95 of warm requests, requests, failed %, queries per request), cold requests set aside and dropped samples, a latency chart, where the time goes, detected issues, and Routes / Requests / Queries tables.
- **Requests** - a filterable list (slow first or recent) with a drill-in: time breakdown, issue callouts with **Open in editor**, and an event timeline with grouped N+1 rows (a table and a drawer in a narrow window).
- **Issues** - N+1, duplicate, slow query, large read and too-many-queries issues, filterable by type, with **Dismiss**.
- **Live feed** - the site's `dump()`/`dd()` output, queries, jobs, views, logs, cache and outgoing HTTP as they arrive, with category chips, an event filter, clickable callers and **Keep history**. **Pop out** opens it in the separate **Live feed** window (with pin on top), which follows the site selected in Insights.

See [Insights](laravel-dumps.md).

### Share

Publishes a local site to the public internet through a tunnel provider: Cloudflare Tunnel, ngrok or zrok. Provider cards at the top show whether each provider is set up (**Manage** opens the Providers sheet). Your shares are listed below with each one's provider icon, provider and kind, a status dot and its public address, and an **All / Cloudflare / ngrok / zrok** filter; a site can be shared through several providers at once. Selecting one shows its public URL (**Copy**, **Open**, and a QR button that shows a code to scan with a phone), its provider, local site and health (Connecting, Running, Reconnecting, Failed) with the last error and any preflight warnings, the site's other shares with **Also share through** for the remaining providers, and **Stop sharing** or **Remove from domain**. On a narrower window the list becomes a table and the details open in a drawer. **Share a site** picks a site and a provider (with **Set up** for one that isn't ready) and, for Cloudflare, a temporary Quick link or your own domain, or for ngrok its static domain or the URL ngrok assigns to your account; **Providers** opens the Tunnel providers sheet: the Cloudflare pane shows which `cloudflared` is in use (install or update it from [Tooling](#tooling)), connects your Cloudflare account and manages the tunnel for your domain; the ngrok pane saves an authtoken and optional static domain; the zrok pane enables this machine with a zrok account token; and **Default for new shares** picks the provider new shares use. A key button on each share sets an optional share password. See [Sharing Sites](sharing.md).

### LAN

Serves your sites to phones and other computers on the same network. See [`cipi-local lan`](../cli/lan.md) and [Opening a site on its own port](../cli/lan.md#opening-a-site-on-its-own-port).

- **LAN mode.** A switch that turns LAN mode on or off. Changing it restarts the daemon. While it's on, the card shows this computer's LAN address, whether the remote-setup listener is up, and firewall advice; on macOS it also shows the `sudo cipi-local elevate lan` command (with a copy button) that carries ports 80 and 443 from the network to Cipi. If a restart fails, the card says the saved setting and the running daemon disagree, so you can try again.
- **Set up another computer.** **Create setup code** makes a one-time code and shows the command to run in a terminal on the other computer, which then trusts Cipi's certificate and resolves `.test` names. The code expires after a few minutes; the card counts down and asks for a new code once it has expired.
- **Sites on the LAN.** Pick a site and **Open on LAN** to give it its own port (from `7400`-`7599`), so a phone can reach it at `http://<lan-ip>:<port>` without `.test` names or trusting the certificate. Each open site shows its address with a QR code, **Copy** and **Open** buttons, any warnings (a `.env` URL on a `.test` host, or a Vite dev server the device can't reach), and **Stop serving**. A site keeps its port until you stop serving it.

### Doctor

Mirrors [`cipi-local doctor`](diagnostics.md):

- **Findings.** The list groups every finding under **Problems**, **Warnings** and **Info**, each with a count. The first problem or warning is selected; the panel beside the list shows its severity, the full detail and, where there is one, a **Fix it yourself** command with a copy button. **Run safe fixes** in the toolbar applies the safe one-click repairs, and the **Re-check** button re-runs diagnostics and refreshes the permissions below. With nothing to fix, the panel shows **No problems found**; if the daemon can't run diagnostics, it shows **Health check unavailable** with a **Re-check** button.
- **System permissions.** The certificates of your sites, the `.test` domains, and ports 80 and 443. They come first in the list while one of them waits for you. Select one to see its state and, where it isn't granted, a **Fix** button that runs the privileged action, or the command to run in a terminal instead. Once a permission *is* granted by Cipi, **Revert** undoes it, behind an in-app confirm dialog and the OS prompt. When two or more need fixing, **Fix all** on the System permissions label fixes them together (on macOS with a single password prompt for the resolver and ports). Reverting the `.test` resolver restores your previous resolver on macOS; reverting privileged ports is macOS-only (Linux `setcap` has no clean reverse, so no button is shown there).

> [!NOTE]
> **"Fix" actions never run the GUI as root**
>
> The Fix buttons run the `cipi-local elevate` helper under an OS prompt; the GUI never runs elevated. On Linux this uses `pkexec`, on macOS an `osascript … with administrator privileges` prompt. You may be asked for your password. See [Elevation & Privileges](elevation.md).
>
> On macOS, if you use [LAN access](../cli/lan.md), run `sudo cipi-local elevate lan` from a terminal after fixing the privileged ports.

## Smaller windows

The pages are laid out for the default window size. Below about 1280 pixels wide, on a small laptop screen or with the window resized narrower, the list pages switch to a compact layout: the list becomes a full-width table with more columns, and the inspector that normally sits beside it becomes a drawer that slides in from the right when you click a row. Escape, the drawer's close button or a click on the backdrop closes it again. Widen the window past the breakpoint and the side-by-side layout comes back.

On the Sites page the table shows each site's **PHP**, **Node**, **Framework** and **TLS** columns, still in the same sections, and with a row selected **Space** or **→** opens its drawer:

The same applies to the other list pages: **PHP**, **Services**, **Proxies**, **Mail**, **Insights** and **Share**.

## Keyboard shortcuts

Two are enough: **⌘K** (`Ctrl+K`) goes to any page or thing by typing, and **⌘/**
(`Ctrl+/`) lists the rest.

| Action | macOS | Linux | What it does |
|---|---|---|---|
| Command palette | `⌘K` | `Ctrl+K` | Search-and-run overlay for every page and action |
| Shortcuts | `⌘/` | `Ctrl+/` | Show this list inside the app |
| Go to an area | `⌥⌘1` … `⌥⌘9`, `⌥⌘0` | `Ctrl+Alt+1` … `Ctrl+Alt+9`, `Ctrl+Alt+0` | The first ten of the column on the left |
| Go to a page of Local | `⌘1` … `⌘9` | `Ctrl+1` … `Ctrl+9` | Jump straight to a sidebar page (see order below) |
| Settings | `⌘,` | `Ctrl+,` | Open the Settings page |
| Find | `⌘F` | `Ctrl+F` | Focus the page's filter box (Sites, the Live feed window's event filter) |
| New | `⌘N` | `Ctrl+N` | Start the page's primary action (Add site, Install PHP) |
| Refresh | `⌘R` | `Ctrl+R` | Re-fetch the current page's data |
| Restart daemon | `⇧⌘R` | `Ctrl+Shift+R` | Restart `cipid` |
| Toggle theme | `⇧⌘L` | `Ctrl+Shift+L` | Switch light / dark (applies to every window) |
| Open Mail viewer | `⇧⌘M` | `Ctrl+Shift+M` | Open the standalone Mail capture window |
| Open Dumps viewer | `⇧⌘D` | `Ctrl+Shift+D` | Open the standalone Live feed window for the site selected in Insights |
| Link Site | `⇧⌘N` | `Ctrl+Shift+N` | Open the Link-site dialog on the Sites page |
| Park Folder | `⇧⌘P` | `Ctrl+Shift+P` | Open the park-folder picker on the Sites page |
| Cycle Dumps categories | `⌃⇥` / `⌃⇧⇥` | `Ctrl+Tab` / `Ctrl+Shift+Tab` | Move between category chips in the Live feed window |
| Close window | `⌘W` | `Ctrl+W` | Hide the window to the tray |
| Close dialog | `Esc` | `Esc` | Dismiss the open modal |

`⌘1`…`⌘9` are: **1** Overview, **2** PHP, **3** Sites, **4** Tooling, **5** Services, **6** Mail, **7** Insights, **8** Settings, **9** Doctor. Node, Suite, Proxies, Share, and LAN have no digit - reach them from the sidebar or the command palette.

> [!NOTE]
> **Quitting the app**
>
> There's no Quit shortcut: closing the window (`⌘W` / `Ctrl+W`) hides it to the tray and always leaves the daemon running. Quit from the tray menu, or on macOS with the standard `⌘Q`. Quitting leaves the daemon running too, unless **Stop the daemon when the Cipi app quits** is on in Settings › Startup; then it also stops the daemon, your local sites, and most `cipi-local` CLI commands until it's started again.

On macOS, a left-click on the menu-bar icon opens a quick panel where you can filter your sites and open one in the browser, an editor or a terminal; right-click opens the tray menu. On Linux, the tray menu's **Jump to site…** item opens the app with the command palette ready.

## Related

- [Getting started](getting-started.md)
- [The daemon](daemon.md): what `cipid` is and how it runs
- [Elevation and privileges](elevation.md): what asks for your password, and why
- [`cipi-local`](../cli/README.md): the same, from a terminal
