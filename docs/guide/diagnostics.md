# Diagnostics

Two commands cover almost everything:

- **`cipi-local status`** - a live daemon snapshot: ports, DNS, CA, PHP pools (PID and memory), and load.
- **`cipi-local doctor`** - runs every health check, sorts findings by severity, and prints the exact fix command for each. **`cipi-local doctor fix`** then auto-repairs the safe, unprivileged ones.

Both read from the daemon, which owns all runtime state. The CLI is a thin client, so `status`, `doctor`, and the desktop app never disagree about what's running.

## In the desktop app

The **Doctor** page (pinned at the bottom of the sidebar) mirrors the CLI's diagnostics as a list with a details panel beside it. The list groups every finding under **Problems**, **Warnings** and **Info**; select one to see its full detail and a copyable remedy command. **Run safe fixes** in the toolbar applies the safe one-click repairs (restarting a failed PHP-FPM pool), and **Re-check** re-runs diagnostics. On a healthy machine the panel shows **No problems found**; if the daemon can't run diagnostics it shows **Health check unavailable** with a **Re-check** button.

Below the findings, **System permissions** lists the OS-level state, each with a one-click action behind an OS prompt (the GUI never runs as root):

- **Local CA trusted** - whether HTTPS sites are trusted in the system store.
- **`.<tld>` resolver installed** - whether the OS routes `*.<tld>` to Cipi's DNS, where `<tld>` is the TLD you serve sites on (`.test` by default).
- **Privileged ports 80/443** - whether the daemon can bind the standard ports.

Select a permission that isn't granted and **Fix** runs the privileged action; once Cipi has granted it, **Revert** undoes it after an in-app confirm and the OS prompt. **Fix all** on the System permissions label appears when two or more need fixing. Reverting the resolver restores your previous one on macOS; port revert is macOS-only.

See [Features](desktop-app.md#doctor) for the rest of the GUI.

### When the daemon won't start

If the app fails to start the daemon, it shows a diagnostics panel with hints derived from the daemon's own logs plus the last few lines of the macOS self-repair trail (`cipi-desktop-repair.log` - see [The Daemon](daemon.md#autostart)). One case it recognizes: a running daemon whose config schema is newer than what the daemon build understands (an upgrade that didn't fully take effect) - the panel names it explicitly and suggests toggling the daemon's login item off then on in Settings to force re-registration, or removing any leftover old `Cipi.app` copies.

"Copy diagnostics" in that panel bundles the daemon log tail, the repair log tail, and the detected hints together, so a bug report carries everything in one paste.

## From the command line

> [!TIP]
> Add `--json` to either command for machine-readable output. Exit codes matter too: `cipi-local doctor` exits `1` on any hard failure, else `0`.

### `cipi-local status`

A read-only snapshot, rendered as one block. No flags beyond the global `--json`.

```sh
cipi-local status
```

A healthy machine looks roughly like this:

```text
daemon    running (pid 4821, up 2h 13m, rss 6.2 MB)
version   2.0.2
tld       .test
http      80
https     443
dns       127.0.0.1:1053
ca        trusted: yes  (/Users/you/Library/Application Support/sh.cipi.Cipi/ca/ca.cert.pem)
resolver  installed: yes
load      0.42 0.51 0.48
sites     3 parked, 1 linked, 2 secured

php
  8.5 (default)  running  pid 4830  /run/user/501/cipi/fpm-8.5.sock  rss 18.4 MB
  8.3            running  pid 4844  /run/user/501/cipi/fpm-8.3.sock  rss 17.1 MB
```

### What each line means

| Line | Notes |
|---|---|
| `daemon` | pid, uptime, RSS. The reverse proxy and DNS responder run inside the daemon, so one RSS figure covers all three. Omitted when it can't be read (non-Linux or transient failure). |
| `version` | The running daemon's version. Shows `unknown` for daemons that predate version reporting. |
| `tld` | The TLD served, e.g. `.test`. |
| `http` / `https` | The bound port. A privileged-port fallback shows `80 → 8080 (fallback)`; an active macOS redirect shows `80 → 8080 (redirected)`. Reachable on the requested port either way. When neither the privileged port nor its fallback could bind, the line instead reads `not serving - couldn't bind 8080 (run cipi-local doctor)` - the daemon is up but serving no sites. See `doctor`'s `WebPortsUnbound`. |
| `ports` (conflict) | Only shown when a **non-Cipi** process is holding 80/443. Cipi confirms the redirect actually reaches *its* proxy (via a `Server: cipi-local` marker), so a foreign web server is reported as a conflict rather than mistaken for a live redirect. Run `cipi-local doctor`. |
| `dns` | The address the embedded DNS responder is bound on, or `not resolving - couldn't bind port 1053 (run cipi-local doctor)` when something else already holds that port. This is a soft-fail: the daemon still runs (proxy, PHP pools, IPC), just without `.test` name resolution. See `doctor`'s `DnsPortUnbound`. |
| `ca` | `trusted: yes / no / unknown`, plus the CA cert path. `unknown` means the probe couldn't tell, and is not treated as untrusted. |
| `resolver` | Whether the OS resolver routes `*.<tld>` to Cipi. Tri-state (`yes` / `no` / `unknown`). |
| `load` | 1/5/15-minute load averages. Omitted where unavailable. |
| `sites` | Parked, linked, and secured (HTTPS) counts. |
| `php` | One line per installed version: state (`running` / `stopped` / `failed`), FPM master `pid`, listen socket, RSS, and `update→<patch>` when a newer patch exists. The default is marked `(default)`. |

> [!NOTE]
> **Why ports read "fallback"**
>
> Binding 80 and 443 needs elevation. Without it, the daemon falls back to rootless `8080`/`8443`. On macOS, `sudo cipi-local elevate ports` installs a launchd port forwarder so 80/443 still reach the rootless listener; `status` shows `(redirected)` and `doctor` treats it as satisfied. See [Elevation & Privileges](elevation.md) and [HTTPS & Certificates](https.md).

### `cipi-local doctor`

Runs the full set of checks and prints each finding with a severity mark, an explanation, and the fix command where applicable.

```sh
cipi-local doctor
```

```text
⚠ Local CA not trusted
    HTTPS sites will show certificate warnings until the CA is trusted.
    → sudo cipi-local elevate trust
✗ PHP-FPM pool failed
    The PHP 8.5 FPM pool is not running.
    → fixed automatically by `cipi-local doctor fix`, or restart with `cipi-local use 8.5`
```

When nothing is wrong:

```text
✓ All checks passed
    Daemon, ports, DNS, CA, and PHP look healthy.
```

#### Severities

| Mark | Severity | Meaning |
|---|---|---|
| `✓` | `Ok` | Informational or healthy. Never affects the exit code. |
| `⚠` | `Warn` | A non-fatal problem worth addressing (e.g. CA not trusted). |
| `✗` | `Fail` | Breaks expected behaviour (e.g. no PHP, a dead pool). Any `Fail` exits `1`. |

#### What doctor checks

| Code | Severity | Meaning | Remedy |
|---|---|---|---|
| `DaemonDown` | `Fail` | The CLI couldn't reach the daemon over IPC. | `cipid` |
| `WebPortsUnbound` | `Fail` | Neither the privileged web ports nor their rootless fallback could bind (something else holds both) - the daemon is up but serving no sites. Supersedes `PortFallback`. | Free the ports, or change the fallback ports in Settings ▸ Application ports, then restart the daemon |
| `PortFallback` | `Warn` | A privileged port (below 1024) fell back to rootless and isn't reachable on the requested port. On macOS this also covers a Cipi port forwarder (or a legacy pf redirect from an older Cipi) that is installed but not reaching Cipi, which usually means another web server holds 80/443. | `sudo cipi-local elevate ports` |
| `ForeignWebListener` | `Warn` | A process **other than Cipi** is listening on 80/443 (confirmed via the proxy's `Server` marker, so Cipi is never mistaken for the squatter). Cross-platform. Supersedes `PortFallback` (unless a Cipi port forwarder is installed) - elevation can't bind a port someone else owns. | Stop the other web server, then `sudo cipi-local elevate ports` |
| `PortRedirectStale` | `Warn` | macOS: the installed port forwarder sends 80/443 to ports Cipi is no longer listening on, so `.test` sites on this Mac fail even though the daemon is running. | Restart the daemon if it recently changed ports, then `sudo cipi-local elevate ports` (and `sudo cipi-local elevate lan` if LAN mode is on) |
| `LanRedirectStale` | `Warn` | macOS, LAN mode on: the LAN port forwarder sends 80/443 to ports Cipi is no longer listening on, so other devices reach a dead port. | `sudo cipi-local elevate lan` |
| `LegacyPortRedirect` | `Warn` | macOS: ports 80/443 still go through the pf redirect an older Cipi installed. It may still work, but OrbStack, Docker or Internet Sharing can break it, and it stops iCloud Private Relay from working. | `sudo cipi-local elevate ports` (then `sudo cipi-local elevate lan` if LAN mode is on) |
| `DnsPortUnbound` | `Warn` | The DNS port (`dns_port`) is held by another process. The daemon still runs, just without `*.test` resolution - independent of the web-port checks above, so it surfaces even alongside `WebPortsUnbound`. | Free that port, or change it in Settings ▸ Application ports, then restart. Re-run `sudo cipi-local elevate resolver` if the port changed |
| `CaNotTrusted` | `Warn` | The local CA isn't in the system trust store, so HTTPS shows warnings. | `sudo cipi-local elevate trust` |
| `PhpCaNotTrusted` | `Warn` | The bundled PHP's CA bundle (`cacert.pem`) is missing or stale, so PHP HTTPS to `.test` fails with cURL error 60. **Auto-fixable.** | `cipi-local doctor fix` (rebuilds the bundle; restart Cipi if it persists) |
| `ResolverNotInstalled` | `Warn` | The OS resolver doesn't route `*.<tld>` to Cipi's DNS. | `sudo cipi-local elevate resolver` |
| `ResolverPointsElsewhere` | `Warn` | A resolver for `*.<tld>` is installed but sends queries somewhere other than Cipi's DNS address (for example a Valet or Herd leftover on port 53). Reported instead of `ResolverNotInstalled`. | `sudo cipi-local elevate resolver` |
| `StaleResolver` | `Warn` | A Cipi resolver for a TLD you no longer use is still installed, usually left behind by a TLD change that couldn't remove it. One finding per file, naming its path. | The finding prints the exact command: `sudo rm <path>`, plus a systemd-resolved or NetworkManager reload where the file needs one. On NetworkManager it also removes Cipi's dnsmasq switch when no Cipi TLD needs it any more |
| `TldNotResolving` | `Warn` | The resolver for your TLD points at Cipi, but a probe name under it still doesn't resolve to this machine. Reinstalling the resolver won't help: on macOS the cause is usually a cached answer or a VPN or DNS profile; on Linux, a system resolver that bypasses systemd-resolved (`/etc/resolv.conf` should name `127.0.0.53`) or NetworkManager's dnsmasq, or a VPN or custom DNS setting. | macOS: `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`. Linux: check `cat /etc/resolv.conf` |
| `NoPhpInstalled` | `Fail` | No PHP versions installed. | `cipi-local install php <default>` |
| `DefaultPhpNotInstalled` | `Fail` | The default PHP version isn't installed (others are). | `cipi-local install php <default>` |
| `FpmPoolFailed` | `Fail` | A supervised FPM master died. **Auto-fixable.** | `cipi-local doctor fix`, or `cipi-local use <version>` |
| `PhpUpdateAvailable` | `Ok` | A newer patch exists (notify-only; Cipi never updates silently). | `cipi-local update php <version>` |
| `ResolverBackupSaved` | `Ok` | Installing the resolver replaced a pre-existing `/etc/resolver/<tld>` (e.g. a Valet/Herd leftover); a timestamped backup was saved. `sudo cipi-local unelevate resolver` restores it automatically. | _(none)_ |
| `NoSites` | `Ok` | No sites configured yet. | `cipi-local park <dir>` or `cipi-local link <name> <dir>` |
| `DomainShadowed` | `Warn` | Two sites claim the same domain, so one was dropped from routing. Which site wins can depend on directory scan order, so it may change on restart (usually the result of a hand-edited config). | Make each site's domains unique with `cipi-local domain remove` or `cipi-local domain primary` |
| `ServiceOverrideInvalid` | `Warn` | A line in a service's hand-edited `conf.d/50-local.<ext>` file names a directive Cipi manages itself, or reads as no directive at all. One finding per bad line, naming the file and line number. | Edit the file (Cipi never rewrites it), then `cipi-local service restart <SVC>` |
| `OutboundProxyUnreachable` | `Warn` | The outbound proxy Cipi is using (manual or detected) didn't accept a TCP connection, so downloads and update checks will fail. The message names the proxy (password redacted) and where it came from. | `cipi-local network proxy test`, then fix the proxy or run `cipi-local network proxy off` |
| `OutboundProxyPacUnsupported` | `Warn` | System mode found a PAC script or WPAD and no fixed proxy. Cipi can't evaluate PAC, so it connects directly. See [Outbound Proxy](corporate-networks.md). | Set the proxy manually, or run a local PAC-aware proxy such as px: `cipi-local network proxy set http://127.0.0.1:3128` |
| `AllGood` | `Ok` | Nothing else is wrong. | _(none)_ |

> [!TIP]
> **No false alarms**
>
> Several probes are tri-state. CA trust and resolver installation are flagged only when the daemon is certain they're absent; an `unknown` result stays silent. Likewise, `NoPhpInstalled` suppresses `DefaultPhpNotInstalled`, an active macOS port redirect suppresses `PortFallback`, and a `ForeignWebListener` conflict also suppresses `PortFallback` (the foreign-process warning is the accurate, actionable finding - elevating won't help while another process owns the port).

### `cipi-local doctor fix`

Performs the safe, unprivileged repairs, then re-diagnoses and lists whatever still needs you.

```sh
cipi-local doctor fix
```

```text
applied fixes:
  ✓ restarted PHP 8.5 FPM pool

still needs attention:
  ⚠ Local CA not trusted
      → sudo cipi-local elevate trust
```

If nothing was auto-fixable:

```text
no automatic fixes were applicable
```

#### Auto-fixes are safe-only

`doctor fix` only applies fast, idempotent, unprivileged repairs on its own: **restarting a failed PHP-FPM pool**, and **rebuilding the bundled PHP's CA bundle** (`cacert.pem`) when it's missing or stale. Everything privileged or consequential is left for you to run, surfaced under "still needs attention" with the exact command:

- Trusting the CA (`sudo cipi-local elevate trust`)
- Installing the DNS resolver (`sudo cipi-local elevate resolver`)
- Granting the port capability / redirect (`sudo cipi-local elevate ports`)
- Installing or updating PHP (`cipi-local install php …`, `cipi-local update php …`)

> [!WARNING]
> `cipi-local doctor fix` will not run `sudo` for you. Privileged fixes always require you to run the suggested `sudo cipi-local elevate …` command yourself. See [Elevation & Privileges](elevation.md).

#### How fix works

```text
1. daemon builds a StatusReport
2. plan_auto_fixes(report)  ->  failed FPM pools become RestartFpm; a stale PHP CA bundle becomes RebuildPhpCaBundle
3. daemon performs each restart, recording success/failure  ->  "applied fixes"
4. daemon re-builds a fresh StatusReport and re-diagnoses
5. remaining Warn/Fail findings  ->  "still needs attention"
```

Step 4 re-diagnoses against the post-fix world, so a successfully restarted pool won't reappear; a failed restart shows `✗` under "applied fixes" and the finding persists. The exit code follows that remainder: `1` only if a `Fail` still stands.

### Putting it together

A typical troubleshooting loop:

```sh
cipi-local status          # what's the daemon doing now?
cipi-local doctor          # what's wrong and how do I fix it?
cipi-local doctor fix      # repair the safe stuff
sudo cipi-local elevate trust   # run any privileged command doctor surfaced
cipi-local doctor          # confirm everything is green
```

## Related

- [The Daemon](daemon.md) - what `cipid` supervises and how `status` is assembled.
- [Elevation & Privileges](elevation.md) - the privileged fixes doctor surfaces.
- [PHP Versions](php-versions.md) - installing, the default, and FPM pools.
- [HTTPS & Certificates](https.md) and [DNS & .test Domains](dns.md) - the CA-trust and resolver checks.
- [CLI Reference](../cli/README.md) - every command and flag.
- For the diagnosis logic, see the cipi-doctor crate and its [source on GitHub](https://github.com/cipi-sh/desktop).
