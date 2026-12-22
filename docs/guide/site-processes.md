# Site Processes

Most projects need more than PHP to work in the browser: a Vite dev server for
the front end, a Horizon or queue worker for jobs, maybe a scheduler. Site
processes let Cipi run those commands for you. Each one belongs to a site, starts
when you open that site, and stops again once you have left it alone for a
while, so a project you are not working on costs no memory or CPU.

A [Laravel Rust](laravel-rust.md) site gets its server process, `laravel-rust`,
added automatically, and a [Laravel Go](laravel-go.md) site gets `laravel-go`; you
don't need to add them here.

```sh
cipi-local processes add acme-shop vite "npm run dev" --ready file:public/hot
cipi-local processes add acme-shop horizon "php artisan horizon"
```

Open `https://acme-shop.test` and Cipi starts both, waits until they are ready,
then serves the page. Fifteen minutes after the last request it stops them.

## How it works

Every process has a **mode** that says when it runs:

| Mode | Starts | Stops |
| --- | --- | --- |
| **On request** (the default) | With the first request to the site. | After the site has been idle for the idle timeout (15 minutes by default). |
| **Always** | When Cipi starts. | Only when you stop it or Cipi stops. Never idle-stopped. |
| **Manual** | Only when you start it (`cipi-local processes start`, or the Play button). | When you stop it, or when Cipi stops. |

And a **kind** that says what Cipi waits for:

- A **daemon** (the default) is a long-running command such as `npm run dev` or
  `php artisan horizon`. It counts as ready when its readiness check passes, and
  Cipi restarts it if it crashes. One that keeps crashing is marked failed.
- A **run once** process is a step such as `php artisan migrate --force`. It must
  finish with exit code 0 before the site serves. Run-once processes go first,
  one at a time in the order you added them, and the daemons start together
  after them.

### The first request

When an on-request site is cold, the first browser page load starts its
processes and shows a loading page until they are ready. The page polls quietly
in the background and carries on to your page by itself, so there is nothing to
click.

**Show output** on the page expands a live view of what the site's on-request
processes have printed since they started (the last 200 lines of each, labelled
with the process name when there are several). It follows the newest line as it
arrives, unless you scroll up to read something. The panel only appears on this
machine: LAN devices and share visitors never see process output.

Requests that are not page loads (`fetch()` calls, API clients, form posts, asset
requests) never get the loading page. Cipi holds them until the processes are
ready, for up to the hold time (30 seconds by default). If they are still
starting after that, the request gets a `503` with a `Retry-After` header and the
text `Site processes are starting, retry shortly.`

### When a process fails

If a run-once process exits with a non-zero code, or a daemon exits or never
becomes ready, the site shows a failure page instead. It names the process, shows
the end of its log, and offers a **Try again** button once the failure cooldown
(10 seconds by default) has passed.

The log usually says what went wrong: a missing `npm install`, a port already in
use, a typo in the command. Fix it, then try again.

Visitors through a [share](sharing.md) or from another device on your
[network](localhost-access.md) see a plain "is unavailable" page instead, with no
process name, command or log, so nothing about your machine leaves it.

## Managing processes in the desktop app

Open **Sites**, select the site, and scroll to **Processes** in the inspector.

- **Start all** and **Stop all** in the header start or stop the whole site.
  On-request processes always start and stop together, because the site needs
  them all to serve.
- **Restart** (the circular arrow) restarts one running daemon on its own and
  leaves the rest running. This is useful for Horizon or a queue worker, which
  load your code once and do not see later changes until restarted.
- **Start** and **Stop** on a row appear only for always and manual processes,
  which run on their own.
- **Logs**, **Edit** and **Remove** are on every row.

### Adding a process

**Add process** opens a dialog. **Start from** fills in a common command, which
you can then change: Vite, Horizon, Queue worker, Scheduler, Reverb or
Migrations. A preset the site already uses is greyed out.

| Field | Meaning |
| --- | --- |
| **Name** | Lowercase letters, digits, `-` and `_`, up to 32 characters, unique within the site. |
| **Daemon / Run once** | The kind, described above. |
| **Command** | The command line, run through your login shell (see [The environment](#the-environment)). |
| **Working directory** | Relative to the site's root folder. Leave it empty to use the root. |
| **Starts** | The mode: On request, Always or Manual. |
| **Ready when** | How a daemon proves it is ready (see [Readiness checks](#readiness-checks)). |
| **Stop signal** | What Cipi sends to stop it: `SIGTERM`, `SIGINT` or `SIGQUIT`. |
| **Stop grace** | Seconds to wait after the stop signal before killing it. Empty uses the global default. |

> [!TIP]
> **Queue workers and Horizon**
>
> Horizon and `queue:work` take `SIGTERM` as "finish the current job, then exit".
> Horizon waits up to its longest supervisor `timeout` for that, 60 seconds by
> default, so the Horizon and Queue worker presets set a stop grace of 70 seconds
> rather than killing a job part way through. An idle worker still exits at once.
> If you raise a queue's `timeout`, raise the stop grace to match.

### Logs

**Logs** on a row shows the last 200 lines of that process's output. **Refresh**
reloads them.

Logs live in Cipi's state directory under `site-processes/<site>/<name>.log`. When
one reaches the log rotation size (10 MB by default) it is moved to
`<name>.log.1`, replacing the previous one, and a fresh log starts.

### Site settings

**Settings** in the card header holds the two values a site can override:

- **Stop when idle for** is the site's idle timeout in minutes. Leave it empty to
  follow the global default.
- **Wake from shares and LAN** decides whether a request through a share or from
  another device can start stopped processes. When it is off, those requests are
  served without starting anything, so start the processes yourself before you
  share the site.

### Global defaults

**Settings → Site processes** sets the defaults every site uses unless
it overrides them. Each field shows its built-in value until you change it.

| Setting | Default | Meaning |
| --- | --- | --- |
| Idle timeout | 15 min | How long a site can go without a request before its on-request processes stop. |
| Request hold | 30 s | How long a non-page request waits for processes to start before it gets a `503`. |
| Failure cooldown | 10 s | How long a failure is shown before the next request tries again. |
| Run timeout | 600 s | How long one run-once process may take before it counts as failed. |
| Alive check | 3 s | How long a daemon with no other readiness check must keep running to count as ready. |
| Stop grace | 10 s | Seconds between the stop signal and a forced kill. |
| Log rotation | 10 MB | The size at which a process log is rotated. |
| Wake from shares and LAN | On | Whether shared and LAN requests may start processes. |

Changes apply from the next start or stop; running processes are not restarted.

## Readiness checks

Cipi only serves the site once every daemon is ready. Pick the check that matches
what the command does:

| Check | CLI | Ready when |
| --- | --- | --- |
| Default | `--ready default` | The process is still running after the alive check (3 seconds). Fine for workers such as Horizon. |
| Port | `--ready tcp:5173` | Something accepts connections on that local port. |
| File | `--ready file:public/hot` | The file exists, relative to the working directory. The Laravel Vite plugin writes `public/hot` once the dev server is up, which makes this the best check for Vite. |
| Delay | `--ready delay:5` | That many seconds have passed and the process is still running. |

## The environment

Each command runs as you, through your login shell, so it sees the same `PATH`
and variables as a terminal would. Cipi's own `php`, `composer`, `node`, `npm`
and the other [tooling](tooling.md) shims come first on `PATH`, so `php artisan`
uses the site's PHP version and `npm` uses the site's [Node version](node.md).
[Outbound proxy](corporate-networks.md) settings are passed through as well.

Each process runs in its own process group. Stopping it sends the stop signal to
the whole group, waits for the stop grace, then kills whatever is left, so child
processes such as esbuild do not linger.

## Sharing processes with your team

A project's [`.cipi.toml`](project-file.md) can declare its processes so that
`cipi-local init` sets them up for everyone:

```toml
idle_timeout = 30

[[processes]]
name = "migrate"
command = "php artisan migrate --force"
kind = "run"

[[processes]]
name = "vite"
command = "npm run dev"
ready = { file = "public/hot" }

[[processes]]
name = "horizon"
command = "php artisan horizon"
```

Because these are commands Cipi will run on your machine, `cipi-local init` prints
every one of them in full and asks before importing them. The desktop app asks
the same way. Cipi remembers exactly what you approved; if the file's processes
change later, it asks again. If you decline, or run `cipi-local init` without a
terminal, the rest of the file is applied and the processes are skipped with a
warning. See the [project file reference](../project-file.md#processes)
for every key.

## From the command line

Everything above is available through [`cipi-local processes`](../cli/processes.md):

```sh
cipi-local processes list                       # every site's processes and state
cipi-local processes start acme-shop            # warm the site up now
cipi-local processes restart acme-shop horizon  # pick up code changes
cipi-local processes logs acme-shop vite -n 50  # last 50 lines
cipi-local processes settings acme-shop --idle-timeout 60
cipi-local processes defaults --idle-minutes 30
```
