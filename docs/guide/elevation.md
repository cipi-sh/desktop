# Elevation & Privileges

Cipi is rootless by design. The daemon (`cipid`), the CLI (`cipi-local`), and the desktop app all run as your normal user. Only one step needs administrator rights: a one-time setup that wires Cipi into three OS subsystems your account can't touch on its own. Everything after that (parking sites, switching PHP, securing a site, restarting a pool) runs unprivileged.

## Why elevation is needed

Three things can't be done as an unprivileged user, on any OS:

1. **Trusting the local CA.** Cipi issues per-site certificates from a local CA. For the browser to show a padlock, that CA must go into the root-owned system trust store.
2. **Configuring the system resolver.** Routing `*.test` to Cipi's DNS responder means editing the OS resolver config under `/etc` (`/etc/resolver/<tld>` on macOS, or Cipi-owned systemd-resolved/NetworkManager snippets on Linux).
3. **Binding ports 80 and 443.** These are privileged ports; an unprivileged process can't bind them without help.

Herd and Valet require the same admin steps for the same reasons.

> [!TIP]
> **You don't have to elevate**
>
> Skip setup and Cipi still works: it falls back to [rootless ports `8080`/`8443`](#the-rootless-fallback), serving over `http://...:8080` (or you trust the CA yourself). Elevation buys the "just type the URL" experience, not basic functionality.

## The one command

Run this once for the full experience. It's the only Cipi command you need root for (a macOS [headless install](headless.md) also runs `cipi-local daemon install` with `sudo`, once):

```sh
sudo cipi-local elevate
```

With no subcommand, `elevate` does all three steps in order (trust, resolver, ports). Each runs independently, so a failure or skip in one doesn't abort the rest.

You can run one piece at a time:

```sh
sudo cipi-local elevate trust       # add the local CA to the system trust store
sudo cipi-local elevate resolver    # route *.test to cipi-local's DNS responder
sudo cipi-local elevate ports       # allow the daemon to serve on 80/443
```

> [!TIP]
> **Headless installs: use the absolute path**
>
> `sudo` resets `PATH` to a fixed `secure_path`, which doesn't include a [headless install](headless.md)'s `~/.cipi/bin`, so `sudo cipi-local ...` reports `command not found`. Give the full path instead, for every `sudo` command on this page:
>
> ```sh
> sudo ~/.cipi/bin/cipi-local elevate
> ```

Resolver elevation first checks the daemon's DNS health. If Cipi could not bind
its configured DNS port, the command stops before changing OS resolver files and
names the port to free (or change); restart Cipi after correcting it, then retry.

| Target | What it configures |
|---|---|
| `trust` | Adds Cipi's local CA to the OS system trust store. |
| `resolver` | Routes `*.<tld>` (e.g. `*.test`) queries to Cipi's DNS responder. |
| `ports` | Lets the daemon serve on the privileged ports 80/443. |

> [!TIP]
> **Or use the GUI**
>
> The desktop app's **Doctor** page mirrors this exactly - a **Fix** button per row
> (CA trust, `.test` resolver, privileged ports) runs the same `cipi-local elevate`
> helper under an OS prompt, and once a row is configured a **Revert** button
> reverts it.

Reverse any of it with `unelevate`, using the same targets:

```sh
sudo cipi-local unelevate           # revert everything elevate configured
sudo cipi-local unelevate trust     # remove the CA from the system trust store
sudo cipi-local unelevate resolver  # restore the prior resolver (macOS) / remove the route
```

> [!TIP]
> **Unelevate restores your previous resolver**
>
> On macOS, if `elevate resolver` replaced a pre-existing `/etc/resolver/<tld>` (a Valet/Herd leftover), it saved a backup. `unelevate resolver` **restores that backup** - returning DNS to its pre-Cipi state - and then clears the saved backups; with no backup it just removes Cipi's file. On Linux it removes the TLD's systemd-resolved and NetworkManager snippets, keeping the shared NetworkManager switch while another Cipi TLD still uses it. `unelevate ports` is reversible on macOS only (see [Ports](#ports)).

> [!TIP]
> **Removing cipi-local entirely**
>
> `sudo cipi-local uninstall` runs this same `unelevate` (all three targets) as part of a full removal, then deletes the daemon, config, data, and binaries. Run it **with `sudo`** so the trust/resolver/port changes are reversed - they can't be undone once the `cipi-helper` binary is gone. See the [Uninstall reference](../cli/uninstall.md).

> [!NOTE]
> **The helper only removes its own CA**
>
> `unelevate trust` (and the full uninstall) ask `cipi-helper` to remove a CA from the system trust store **by fingerprint**. Before deleting, the helper confirms the matched certificate is actually Cipi's (its Subject CN is `Cipi Local CA`) - so a stray or mistaken fingerprint can never make the privileged helper delete an unrelated trusted root. If it can't confirm ownership, it refuses and leaves the cert in place.

> [!WARNING]
> **Start the daemon first**
>
> `elevate` reads facts from your running daemon over the per-user socket (CA path and fingerprint, TLD, DNS address, rootless ports). If it isn't running you'll see `start the cipi-local daemon first, then re-run`. Start `cipid` as your user, then re-run `sudo cipi-local elevate`.

## What each target does, per OS

The mechanics differ by platform; the intent is identical.

### Trust

The CA cert is added to the system store, then the store is refreshed:

- **macOS:** added to `/Library/Keychains/System.keychain` as a trusted root (`security add-trusted-cert ... -r trustRoot`).
- **Linux:** copied into the distro's anchor directory and the store is rebuilt:
  - `/usr/local/share/ca-certificates` then `update-ca-certificates` (Debian/Ubuntu)
  - `/etc/pki/ca-trust/source/anchors` then `update-ca-trust extract` (RHEL/Fedora)
  - `/etc/ca-certificates/trust-source/anchors` then `trust extract-compat` (Arch)

`elevate trust` then also updates your **browsers**. On Linux (and for Firefox
on macOS), Chromium-family browsers - Brave, Chrome, Chromium, Edge - and
Firefox keep their **own** per-user certificate store (NSS) and ignore the
system store above, so the system-store step alone is not enough for them. Cipi
adds the CA to `~/.pki/nssdb` (shared by Chromium-family) and to each Firefox
profile, including Snap and Flatpak copies. This runs unprivileged as your user,
so the browser stores stay user-owned.

> [!WARNING]
> **Browsers need `certutil`**
>
> Updating the browser stores requires `certutil`, which is **not installed by
> default** on many distros. If Cipi reports it missing (and `cipi-local doctor` warns
> `CaNotTrustedByBrowsers`), install it and re-run `sudo cipi-local elevate trust`:
>
> - Debian/Ubuntu/Zorin: `sudo apt install libnss3-tools`
> - Fedora: `sudo dnf install nss-tools`
> - Arch: `sudo pacman -S nss`
> - macOS (only needed for Firefox; Safari/Chrome/Brave use the keychain): `brew install nss`
>
> A newly installed browser that has never been launched has no store yet; launch
> it once, then re-run `sudo cipi-local elevate trust`.

See [HTTPS & Certificates](https.md) for how the CA and leaf certs are generated.

### Resolver

- **macOS:** writes `/etc/resolver/<tld>` pointing at Cipi's DNS address, picked up at the next query (no restart). An existing file is backed up first, and `unelevate resolver` restores that backup.
- **Linux:** prefers a `systemd-resolved` drop-in. When `/etc/resolv.conf` positively identifies NetworkManager as its generator, Cipi can instead enable NetworkManager's dnsmasq plugin and add a per-TLD forwarding rule; this requires `dnsmasq` and `nmcli`. Other resolver arrangements are skipped, and Cipi never edits `/etc/resolv.conf` directly.

See [DNS & .test Domains](dns.md) for the resolution model.

### Ports

The platforms diverge most here.

- **Linux:** grants `cap_net_bind_service=+ep` on the `cipid` binary (`setcap`). The unprivileged daemon can then bind 80/443 directly. Restart the daemon (as your user) for it to take effect.

> [!WARNING]
> **setcap is reset by upgrades**
>
>   The capability lives on the binary file, so replacing that file (a package upgrade) clears it. The Linux packages re-apply it on every upgrade (the `.deb`'s post-install and the Arch package's `.install` scriptlet); other install methods need `sudo cipi-local elevate ports` again after upgrading. That includes a [headless install](headless.md): `cipi-local update --yes` swaps in a new `cipid` without root, so the daemon drops back to `8080`/`8443` until you re-run `sudo ~/.cipi/bin/cipi-local elevate ports` (the updater prints the command). If `/home` is mounted `nosuid`, the kernel ignores the capability altogether; see the headless page. There's no clean reverse, so `sudo cipi-local unelevate ports` only prints the manual command (`sudo setcap -r <path-to-cipid>`).

- **macOS:** no `setcap`. The helper installs two root-owned LaunchDaemons in `/Library/LaunchDaemons`, `sh.cipi.forward.http` and `sh.cipi.forward.https`, whose sockets make **launchd** listen on `127.0.0.1:80` and `127.0.0.1:443`. On the first connection launchd starts `cipi-forward` (a tiny forwarder shipped in `Cipi.app/Contents/MacOS/` next to `cipi-helper`) **as your user, never root**, and hands it the listening socket. The forwarder relays each connection to the rootless ports the daemon already bound (`8080`/`8443` by default). The daemon keeps its high ports; the forwarder carries the privileged ones. launchd loads the jobs at boot, so the setup survives a reboot. It's live immediately (no restart) and fully reversible via `sudo cipi-local unelevate ports`. The daemon also polls for the redirect every few seconds, so a secure site's `http://` → `https://` redirect drops the `:8443`-style port from the URL shortly after you elevate (and brings it back if you `unelevate`) - no restart needed for that either.

  After installing, `elevate ports` checks that port 80 actually reaches Cipi. If it doesn't, it prints `installed, but port 80 isn't reaching Cipi yet`: another web server (Apache, nginx, Valet) is probably holding 80/443. Stop it, re-run `sudo cipi-local elevate ports`, and see `cipi-local doctor`.

> [!WARNING]
> **Things that stop the macOS forwarder**
>
>   - Run `sudo cipi-local elevate ports` with `sudo` from your own account, not a root login: the forwarder runs as the user who invoked `sudo`.
>   - The forwarder jobs are listed as "Cipi" in System Settings ▸ General ▸ Login Items ▸ Allow in the Background. If you turn that off, the jobs may not load. (Forwarders installed by Cipi 2.1.1 or earlier may show under a developer name until you re-run `sudo cipi-local elevate ports`, and `sudo cipi-local elevate lan` if you use LAN access.)
>   - If you move or delete `Cipi.app`, the jobs point at a missing forwarder: requests to 80/443 hang instead of failing, and `cipi-local doctor` reports that the redirect is installed but not reaching Cipi. Re-run `sudo cipi-local elevate ports` from the app's new location.

> [!NOTE]
> **Upgrading from a pf-based Cipi**
>
>   Older Cipi versions used a `pf` redirect (anchors `sh.cipi` and `sh.cipi.lan`, plus `sh.cipi.pf.plist` / `sh.cipi.lan.pf.plist` boot jobs). That could break when OrbStack, Docker, or Internet Sharing reloaded pf, and enabling pf broke iCloud Private Relay. Cipi no longer uses pf. After upgrading, re-run `sudo cipi-local elevate ports` once (and `sudo cipi-local elevate lan` if you used [LAN access](../cli/lan.md)). Until you do, `cipi-local doctor` (and the app's diagnostics) shows a `LegacyPortRedirect` warning.
>
>   Every macOS `elevate` / `unelevate` (ports or lan) and `sudo cipi-local uninstall` also removes all the old pf state in one go (`elevate` does this only once the new forwarders are running, so a failed `elevate` leaves it in place until a later run succeeds): the old boot jobs, Cipi's lines in `/etc/pf.conf`, the loaded anchors (this restores Private Relay without a reboot), and the anchor files. Cipi never turns pf off with `pfctl -d`; it only releases the enable references taken through `pfctl`, and only when the remaining pf state is just Apple's defaults (so nothing else, such as a VPN kill switch or Internet Sharing, is relying on pf). Otherwise it prints `pf may stay enabled until the next reboot`. `sudo pfctl -s info` may still show pf as enabled afterwards because macOS enables it for its own use (a reference held by `pfd`); that's normal and doesn't affect Cipi.
>
>   Because that cleanup removes both old redirects, running only one of the two commands prints a reminder to run the other: `elevate ports` reminds you to run `sudo cipi-local elevate lan`, and `elevate lan` reminds you to run `sudo cipi-local elevate ports`. The desktop app's **Fix** button shows no such message, so if you used LAN access, run `sudo cipi-local elevate lan` from a terminal after fixing ports in the app.

  To remove the forwarder by hand (for example before downgrading to a pf-based Cipi):

  ```sh
  sudo launchctl bootout system/sh.cipi.forward.http
  sudo launchctl bootout system/sh.cipi.forward.https
  sudo launchctl bootout system/sh.cipi.lan.forward.http
  sudo launchctl bootout system/sh.cipi.lan.forward.https
  sudo rm -f /Library/LaunchDaemons/sh.cipi.forward.http.plist /Library/LaunchDaemons/sh.cipi.forward.https.plist \
    /Library/LaunchDaemons/sh.cipi.lan.forward.http.plist /Library/LaunchDaemons/sh.cipi.lan.forward.https.plist
  sudo launchctl bootout system/sh.cipi.ports.http
  sudo launchctl bootout system/sh.cipi.ports.https
  sudo launchctl bootout system/sh.cipi.lan.ports.http
  sudo launchctl bootout system/sh.cipi.lan.ports.https
  sudo rm -f /Library/LaunchDaemons/sh.cipi.ports.http.plist /Library/LaunchDaemons/sh.cipi.ports.https.plist \
    /Library/LaunchDaemons/sh.cipi.lan.ports.http.plist /Library/LaunchDaemons/sh.cipi.lan.ports.https.plist
  ```

## The rootless fallback

If you never run `elevate ports` (or it can't apply), the daemon falls back to high ports. When binding the desired pair fails with a recoverable error (`PermissionDenied`, `AddrInUse`, or `AddrNotAvailable`), it drops any partial listener and retries on the fallback:

| Service | Privileged | Rootless fallback |
|---|---|---|
| HTTP | 80 | 8080 |
| HTTPS | 443 | 8443 |

So without elevation you can reach sites at `http://my-app.test:8080` - **if** the resolver is installed.

> [!TIP]
> **Can't install the resolver at all?**
>
> If you have no admin rights to route `.test`, those names won't resolve anywhere. Cipi still serves every site through plain `localhost` - open `http://localhost:8080/~my-app.test`, or just `http://localhost:8080/` and pick from the list. See [Localhost Access](localhost-access.md) for the full story (the `/~` switch, the picker, the `X-Cipi-Site` API header, and the caveats).

Run [`cipi-local doctor`](diagnostics.md) to see which ports are live and what to do.

> [!WARNING]
> **If even the fallback can't bind**
>
> Rare, but possible if something else already holds the rootless ports too: the daemon comes up with no web listener at all. `cipi-local status` reports "not serving" for both ports, and `cipi-local doctor` raises a hard `WebPortsUnbound` failure. In this state `sudo cipi-local elevate ports` **refuses** on macOS - the port forwarder needs a live bound port to point at, and there isn't one. Free a port, or change the fallback pair in Settings ▸ Application ports, then restart the daemon before elevating. See [Diagnostics](diagnostics.md).

> [!NOTE]
> **macOS port status**
>
> The macOS daemon always binds its high ports (the launchd port forwarder does the 80/443 forwarding), so Cipi probes reachability rather than trusting that a config file exists. The probe also **confirms it reaches Cipi's own proxy** - it speaks HTTP to `127.0.0.1:80` and checks for the proxy's `Server: cipi-local` marker - so a redirect you've torn down (or a foreign web server squatting the port) is correctly reported as *not* redirected. If something that isn't Cipi holds 80/443, `doctor` raises a [`ForeignWebListener`](diagnostics.md) warning; if a Cipi forwarder is installed but port 80 still isn't reaching Cipi, it reports `PortFallback` instead.

## The security model

Elevation is tiny and tightly bounded. Cipi splits into three binaries with different privilege (plus, on macOS, a tiny port forwarder):

```mermaid
flowchart LR
    CLI["cipi-local (CLI, your user)"] -->|IPC socket| D["cipid (daemon, your user)"]
    Elev["sudo cipi-local elevate"] -->|"spawns, once per target"| H["cipi-helper (root, one-shot)"]
```

- **`cipid`** owns all runtime state, the proxy, DNS, and PHP-FPM pools. Never runs as root.
- **`cipi-local`** is a thin client. Under `sudo cipi-local elevate` it runs as root only to orchestrate; it never does the privileged operation itself.
- **`cipi-helper`** is a strict one-shot binary. Each invocation does exactly one validated operation and exits with a `sysexits.h`-style code.
- **`cipi-forward`** (macOS only) is the small TCP relay launchd starts for the [port forwarder](#ports). It runs as your user, refuses to run as root, and only copies bytes between 80/443 and the daemon's rootless ports.

The desktop app is also just a daemon client and never runs as root; its "Fix" actions shell out to `sudo cipi-local elevate ...` like you would, and the matching **Revert** buttons shell out to `sudo cipi-local unelevate ...` (behind an in-app confirm and the OS prompt). See [Features](desktop-app.md).

### What makes `cipi-helper` safe

The helper trusts no caller, not even the daemon:

- **Effective-UID gate.** Refuses to run unless its effective UID is 0 (Linux reads `/proc/self/status`; macOS shells out to `/usr/bin/id` by absolute path). If `/proc` is missing it reports "not root" rather than assuming privilege.
- **Frozen, typed argv contract.** The CLI hands it one typed operation (`install-ca`, `uninstall-ca`, `install-resolver`, `uninstall-resolver`, `setcap`, `install-port-redirect`, `uninstall-port-redirect`, `install-lan-port-redirect`, `uninstall-lan-port-redirect`, and on a macOS headless install `install-daemon-job`, `uninstall-daemon-job`), nothing else.
- **Re-validation.** Every argument is re-parsed before any side effect: paths must be absolute and existing, the TLD goes through `cipi-core`'s `Tld` type, `setcap` is refused on any binary whose basename isn't `cipid`, and the port-forwarder and daemon-job ops take the invoking user's uid (never `0`) so neither `cipi-forward` nor `cipid` ever runs as root.
- **Fingerprint-pinned CA install.** The helper reads the PEM, requires exactly one `CERTIFICATE` block, and verifies its SHA-256 matches the fingerprint passed on argv. This blocks swapping in a different PEM.
- **Hardened subprocesses.** Any tool it runs (`security`, `launchctl`, `update-ca-certificates`, `systemctl`, ...) is spawned with `env_clear()` and a pinned `PATH` (`/usr/sbin:/usr/bin:/sbin:/bin`), with the working directory set to `/`. It never touches the network.
- **Atomic writes.** Files are written to a temp sibling, `fsync`'d, and `rename(2)`'d into place with the mode set at creation, so there's no create-then-chmod race.

On the orchestration side, `sudo cipi-local elevate` adds two guards:

- It derives the `cipi-helper` and `cipid` paths from its own trusted `current_exe` siblings, never from anything the daemon says, so a forged daemon can't aim root's `setcap` at an arbitrary binary.
- Before trusting the daemon's CA path, it checks the path is owned by the invoking user (via `SUDO_UID`) and not group/world-writable.

> [!TIP]
> **Reading the source**
>
> See [`bin/cipi-local/src/elevate.rs`](https://github.com/cipi-sh/desktop/blob/main/bin/cipi-local/src/elevate.rs) and the helper under [`bin/cipi-helper/src`](https://github.com/cipi-sh/desktop/tree/main/bin/cipi-helper/src). For the developer breakdown see cipi-helper (privileged) and the Cross-Platform Model.

## Reading the output

`elevate` narrates each step. A full run looks like:

```
==> trust: trusting the local CA in the system store
    ok
==> resolver: routing *.test → 127.0.0.1:1053
    ok
==> ports: granting cap_net_bind_service to cipid
    ok
    restart the cipi-local daemon (as your user) for 80/443 to take effect.
```

Outcomes:

- **`ok`** - succeeded (operations are idempotent, so re-running is safe).
- **`skipped (unsupported on this host)`** - the target doesn't apply here (e.g. `resolver` on Linux without a positively detected supported manager). The run continues.
- **`failed: ...`** - a real error; that target's exit status is reported and the command exits non-zero, but the other targets still run.

## See also

- [HTTPS & Certificates](https.md) - the local CA and per-site certificates
- [DNS & .test Domains](dns.md) - how `*.test` resolution works
- [Diagnostics](diagnostics.md) - `cipi-local doctor` and what it checks
- [CLI Reference](../cli/README.md) - full `elevate` / `unelevate` grammar
- cipi-helper (privileged) - the helper internals
