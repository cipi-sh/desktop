# Headless Install (Servers)

The [desktop app](getting-started.md) is the recommended way to run Cipi on your
own machine. On a **server** - a Linux VM, a box in a rack, a Mac mini you only
reach over SSH - you don't want a GUI, its WebKit/GTK dependencies, or a login
session. The **headless install** gives you just the parts that do the work:

| Binary | Role |
|---|---|
| `cipid` | The [daemon](daemon.md): proxy, DNS, PHP-FPM pools, services. |
| `cipi-local` | The [CLI](../cli/README.md) - everything the app can do, from a terminal. |
| `cipi-helper` | The audited one-shot helper for the few [privileged steps](elevation.md). |
| `cipi-forward` | macOS only: the port forwarder behind `sudo cipi-local elevate ports`. |

It runs the same way as a desktop install: **rootless**. The daemon runs as
your user; `sudo` appears only for one-time setup steps.

> [!NOTE]
> **Supported platforms**
>
> Linux **x86-64** and **arm64** with **glibc 2.34 or newer** and `systemd`
> (e.g. Ubuntu 22.04, Debian 12, RHEL/Rocky 9, Fedora, Arch, or later), and
> macOS on **Apple Silicon**. musl distros such as Alpine, older glibc (Debian
> 11, Ubuntu 20.04), Intel Macs and Windows are not supported. The install
> script checks the glibc version before downloading anything.

## Install

Run the install script as **your normal user** (not root):

```sh
curl -fsSL https://raw.githubusercontent.com/cipi-sh/desktop/main/scripts/install.sh | sh
```

It:

1. Detects your OS and architecture.
2. Downloads the matching headless tarball for the latest **stable** release.
3. Checks the download against the release's `SHA256SUMS`.
4. Installs the binaries into `~/.cipi/bin`.
5. If you re-ran the script to upgrade and this install's daemon is running,
   restarts it onto the new version: through its `cipi-local` systemd unit on Linux,
   in place on macOS. A daemon you started by hand on Linux is left running;
   restart it yourself.
6. Runs `cipi-local path install` so `cipi-local` (and the `php`/`composer` shims) are on
   your `PATH`. Open a new shell, or `source` your shell profile, to pick it up.

It refuses to run as root, refuses on Linux without glibc 2.34+, and refuses
if the desktop app is already installed
(see [Coexisting with the desktop app](#coexisting-with-the-desktop-app)).

### Options

Set these environment variables on the `sh` side of the pipe:

| Variable | Effect |
|---|---|
| `CIPI_VERSION=<tag>` | Install a specific release (e.g. `v2.2.0`, or a release candidate such as `v2.2.0-rc.1`; the leading `v` is optional) instead of the latest stable. Downloads come from `files.cipi.app`. |
| `CIPI_INSTALL_DIR=<dir>` | Install somewhere other than `~/.cipi/bin`. Pick a directory you own, so self-update never needs root. The path can't contain spaces, `%`, `$`, quotes or backslashes (systemd would rewrite them in the service's command line), so the script refuses it. |
| `CIPI_NO_MODIFY_PATH=1` | Don't touch your shell profile; add the install directory to `PATH` yourself. |

```sh
curl -fsSL https://raw.githubusercontent.com/cipi-sh/desktop/main/scripts/install.sh | CIPI_VERSION=v2.2.0 sh
```

> [!TIP]
> **No stable headless build yet?**
>
> Without `CIPI_VERSION`, the script only looks at the latest **stable** release
> and never falls back to a release candidate. If that release has no headless
> tarball for your platform, it stops and tells you to set `CIPI_VERSION`.

### Installing by hand

Each release on the [releases page](https://github.com/cipi-sh/desktop/releases)
carries one tarball per platform:

| Platform | Tarball |
|---|---|
| Linux (x86-64) | `Cipi_Linux_x86_64_v<ver>.headless.tar.gz` |
| Linux (arm64) | `Cipi_Linux_Arm64_v<ver>.headless.tar.gz` |
| macOS (Apple Silicon) | `Cipi_MacOS_AppleSilicon_v<ver>.headless.tar.gz` |

Each one unpacks to a `cipi-local/` directory holding the binaries and a small
`cipi-install-receipt` file. Check it against `SHA256SUMS` (and, if you have
[minisign](https://jedisct1.github.io/minisign/), its `.minisig`), then copy the
**whole** directory's contents, receipt included, into a directory you own:

```sh
tar -xzf Cipi_Linux_x86_64_v<ver>.headless.tar.gz
mkdir -p ~/.cipi/bin
cp cipi/* ~/.cipi/bin/
~/.cipi/bin/cipi-local path install
```

> [!WARNING]
> **Keep the receipt**
>
> `cipi-install-receipt` is how Cipi knows it is a headless install. Self-update
> uses it to fetch the headless tarball rather than the desktop app's package,
> and `cipi-local daemon install` refuses to run without it. Keep it next to the
> binaries. Without it, Cipi assumes a desktop install, and `cipi-local update`
> refuses to update rather than install the desktop package over your
> headless binaries. Reinstall with the script to restore it.

## Run the daemon as a service

The CLI doesn't start the daemon on its own. Register it as a service once and
it starts now **and at every boot**, whether or not anyone logs in.

### Linux

```sh
cipi-local daemon install
```

As your user (never with `sudo`), this:

- writes the systemd user unit `~/.config/systemd/user/cipi.service`,
- runs `systemctl --user enable --now cipi-local`,
- enables **lingering** for your account (`loginctl enable-linger`), so your
  user services start at boot and keep running after you log out.

If a `cipid` you started by hand is already running, it is stopped first.

Some distros only let an administrator enable lingering. If so, the command
says so; run the line it prints:

```sh
sudo loginctl enable-linger "$USER"
```

Manage it like any user service:

```sh
systemctl --user status cipi
journalctl --user -u cipi -f
```

### macOS

```sh
sudo ~/.cipi/bin/cipi-local daemon install
```

A login-session LaunchAgent (what the desktop app uses) doesn't run until
someone logs in at the Mac. So a headless install registers a **LaunchDaemon**
instead: a root-owned `/Library/LaunchDaemons/sh.cipi.daemon.plist`, written by
the audited `cipi-helper`, with `UserName` set to **you**. launchd starts it at
boot, but `cipid` still runs as your user, never as root. The `sudo` is only for
writing that plist, the same model as `sudo cipi-local elevate ports`.

If a `cipid` you started by hand is still running, the command refuses. Run
`cipi-local daemon stop` (as yourself, without `sudo`) first.

> [!TIP]
> **Why the absolute path?**
>
> `sudo` resets `PATH` to a fixed `secure_path` that doesn't include
> `~/.cipi/bin`, so `sudo cipi-local …` won't find the binary. Use the full path for
> every `sudo` command on this page.

> [!WARNING]
> **FileVault blocks unattended boot**
>
> With FileVault on (the default on new Macs), an Apple Silicon Mac waits for
> the disk to be unlocked after a reboot, and the daemon can't start until it
> is. On macOS 26 or later with Remote Login on, you can unlock it remotely by
> logging in over SSH. On older macOS nothing runs, not even SSH, until someone
> unlocks it at the Mac. Either way someone has to unlock it, so for a truly
> unattended server turn FileVault off. To keep it on, reboot with
> `sudo fdesetup authrestart`, which unlocks the disk once for the next boot.

> [!WARNING]
> **Keep sites out of protected folders**
>
> macOS privacy controls (TCC) guard `~/Documents`, `~/Desktop` and
> `~/Downloads`. A background daemon can't show the "allow access" prompt, so
> sites in those folders fail with permission errors. Keep projects elsewhere
> (e.g. `~/Sites`), or grant `cipid` **Full Disk Access** in System Settings →
> Privacy & Security.

### Start and stop

```sh
cipi-local daemon stop                     # stop it (it stays down until started)
cipi-local daemon start                    # Linux
sudo ~/.cipi/bin/cipi-local daemon start   # macOS: starting a LaunchDaemon needs root
cipi-local restart daemon                  # restart in place, no sudo on either OS
```

`cipi-local daemon stop` always runs as you, without `sudo`. The service still starts
at the next boot. On macOS, `sudo … daemon start` only starts a job registered
for this install and your account; another install's job is left alone.

## Set up PHP and sites

From here everything is the normal CLI. A minimal first run:

```sh
cipi-local install php 8.5
cipi-local use 8.5
cipi-local park ~/Sites
cipi-local status
```

See the [CLI Reference](../cli/README.md) for the rest.

## Elevation over SSH

`sudo cipi-local elevate` works over SSH, using the absolute path:

```sh
sudo ~/.cipi/bin/cipi-local elevate            # trust, resolver, ports
sudo ~/.cipi/bin/cipi-local elevate ports      # just 80/443
```

What each step does is covered in [Elevation & Privileges](elevation.md). A few
things are specific to servers:

- **Ports on Linux.** `elevate ports` grants `~/.cipi/bin/cipid` the
  `cap_net_bind_service` capability. File capabilities are wiped whenever the
  binary is replaced, so **after every self-update** the daemon drops back to
  `8080`/`8443` until you re-run `sudo ~/.cipi/bin/cipi-local elevate ports` and
  then `cipi-local restart daemon` (the capability applies when `cipid` next
  starts). If the daemon had the capability before the update, the updater
  reminds you.
- **`nosuid` home directories.** If `/home` is mounted `nosuid`, the kernel
  ignores file capabilities there and the daemon stays on `8080`/`8443`. Either
  live with the high ports, or install to a directory on a filesystem without
  `nosuid` using `CIPI_INSTALL_DIR`.
- **CA trust on macOS needs a local session.** Since macOS 11, trusting a
  certificate pops up a confirmation dialog, and an SSH session has no screen to
  show it on. So `elevate trust` can't complete there. This only affects
  HTTPS requests made *on the server itself*. Either trust the CA once from a
  local or Screen Sharing session, or skip it.

### Reaching sites from other machines

A headless server is usually browsed from another machine. Use
[LAN sharing](../cli/lan.md) to expose `.test` sites to your network,
and `cipi-local remote-setup` to make each client device trust Cipi's CA and resolve
`.test`. That's how clients get HTTPS without browser warnings, whatever the
server itself trusts.

## Updating

```sh
cipi-local update          # check
cipi-local update --yes    # download, verify, install, restart
```

A headless install updates **in place**. The daemon downloads the headless
tarball for your platform and checks its SHA-256 and minisign signature. The
CLI checks the signature again, swaps each binary atomically in your install
directory (keeping a backup, and rolling back if any step fails), and restarts
the daemon. If a newer release adds a file to the tarball, it is installed
alongside the rest. Your install directory is yours, so no `sudo` is needed. Channels
(`--edge`/`--stable`) work as described in [Self-Update](../cli/update.md).

On Linux, if you use ports 80/443, run `sudo ~/.cipi/bin/cipi-local elevate ports`
and then `cipi-local restart daemon` afterwards ([why](#elevation-over-ssh)).

## Coexisting with the desktop app

Run **either** a headless install **or** the desktop app on one machine, not
both. They share the same daemon, socket and config, so Cipi refuses to mix
them rather than guess:

- `install.sh` refuses when `Cipi.app` is in `/Applications` or
  `~/Applications` (macOS), or `/usr/bin/cipid` exists (Linux).
- `cipi-local daemon install` refuses when the desktop app or its daemon registration
  is present.
- `cipi-local update` refuses if the CLI you ran and the daemon belong to different
  installs, and tells you which `cipi-local` to use.

To switch, [uninstall](#uninstall) one before installing the other.

## Uninstall

```sh
sudo ~/.cipi/bin/cipi-local uninstall
```

Like a desktop uninstall, this stops the daemon and removes your config, data
and the binaries in `~/.cipi/bin`, receipt included. On Linux it also removes
the `cipi-local` systemd user unit. Running it with `sudo` also reverts any `elevate`
changes and, on macOS, removes the `sh.cipi.daemon` LaunchDaemon.

On Linux you can run `cipi-local uninstall` without `sudo`. It removes everything it
can and prints the commands to revert the `elevate` changes yourself. On macOS,
once `cipi-local daemon install` has registered the LaunchDaemon, uninstall **requires**
`sudo`. Without it, the command refuses before changing anything, because
launchd would keep restarting the daemon while its files were being deleted.

On Linux, lingering is left enabled, because other user services may rely on
it. Turn it off yourself if nothing else needs it:

```sh
sudo loginctl disable-linger "$USER"
```

See the [Uninstall reference](../cli/uninstall.md) for the full list.
