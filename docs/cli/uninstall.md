# Uninstall

`uninstall` has two shapes: remove a single **component**, or remove **cipi-local itself**.

| Command | Description |
| --- | --- |
| `cipi-local uninstall php <VERSION>` | Uninstall a PHP version (removes its files; blocked if a site uses it). See [PHP](php.md). |
| `cipi-local uninstall tool <ID>` | Uninstall a dev tool (`composer`, `node`, `bun`, `pnpm`, `laravel`, `wp-cli`, `cloudflared`, `ngrok`, `zrok`). `cloudflared` is refused while any tunnel is running and keeps your Cloudflare login and tunnels. See [Tooling](tooling.md). |
| `cipi-local uninstall` | **Full uninstall** - remove cipi-local entirely from this machine. |
| `cipi-local uninstall --yes`, `-y` | Full uninstall without the confirmation prompt (for scripts / the desktop app). |

The component forms (`php` / `tool`) are daemon-mediated and documented on their own pages. The rest of this page covers the **bare `cipi-local uninstall`** - the full self-uninstall.

## Full uninstall

`cipi-local uninstall` with no subcommand removes everything cipi-local put on the machine. It is **local** (it doesn't go through the daemon - it stops the daemon as part of the teardown) and it **prompts for confirmation** before touching anything.

```sh
sudo cipi-local uninstall          # recommended: also reverts the elevate system changes
cipi-local uninstall               # without root: removes everything except the elevate changes
cipi-local uninstall --yes         # skip the prompt (non-interactive)
```

It removes, in order:

1. **System changes from [`elevate`](elevation.md)** - the CA in the system trust store, every Cipi DNS resolver entry (the configured TLD's, plus any left for an earlier TLD), and (macOS) the launchd port forwarders, plus any legacy `pf` redirect left by an older Cipi. **Root only** - see [Run it with `sudo`](#run-it-with-sudo).
2. **The daemon** - stops and disables the per-user service (systemd `--user` / launchd) and reaps the running `cipid` (which in turn stops its PHP-FPM pools and any managed services).
3. **The PATH entry** - removes the cipi-local block from your shell startup files (the same block [`cipi-local path`](tooling.md) manages).
4. **Config, data, and cache** - the `cipi.toml` config, installed PHP versions, dev tools, downloads, the local CA, and the runtime socket directory.
5. **The binaries** - `cipi-local`, `cipid`, `cipi-helper`, and (macOS) `cipi-forward`. A package install is left for your package manager instead (`sudo apt purge cipi-local` on Debian/Ubuntu, `sudo pacman -R cipi-local` on Arch, `sudo dnf remove cipi-local` on Fedora) - cipi-local never `rm`s package-managed files.

When something can't be removed automatically, it's listed at the end as a leftover to handle manually.

## Headless installs

For a [headless install](../guide/headless.md), run it with the absolute path, since `sudo` won't find `~/.cipi/bin` on its `PATH`:

```sh
sudo ~/.cipi/bin/cipi-local uninstall
```

On top of the steps above:

- **macOS:** under `sudo`, the helper first removes the boot-time LaunchDaemon that `cipi-local daemon install` registered (`system/sh.cipi.daemon`, `/Library/LaunchDaemons/sh.cipi.daemon.plist`). If that fails, uninstall stops there (exit `1`) without removing anything else, so the helper is still around to retry. Without root it can't remove the job, and launchd would restart a killed daemon, so `cipi-local uninstall` refuses up front (exit `77`, nothing changed) and tells you to run `sudo <path>/cipi uninstall`.
- **Linux:** the `cipi-local` systemd user unit is stopped, disabled and removed like the desktop app's, from wherever systemd loaded it (asked before disabling it, so a custom `$XDG_CONFIG_HOME` is found even under `sudo`), `$XDG_CONFIG_HOME/systemd/user` (when set) and `~/.config/systemd/user`. A unit file that can't be removed is listed in the summary. Lingering is left enabled, because other user services may rely on it; the command reminds you, and `sudo loginctl disable-linger <user>` turns it off.
- The `cipi-install-receipt` is removed with the binaries, along with any other `cipi-*` file a later update added there, and so is the install directory (`~/.cipi/bin`) once it's empty. Files without the `cipi-local-` prefix are left alone, so a shared `CIPI_INSTALL_DIR` keeps your own files.

## Run it with `sudo`

The `elevate` changes (trust store, resolver, ports) need root to reverse - and they **can't be reversed after cipi-local is uninstalled**, because the `cipi-helper` binary is gone. So:

- **`sudo cipi-local uninstall`** reverts those system changes, then removes everything else (resolved for your real user, even under `sudo`).
- **`cipi-local uninstall`** (no root) prints a clear warning, lists the exact manual commands to undo the system changes later, and then removes everything else.

> [!TIP]
> **Undo elevation first, or just use sudo**
>
> If you started without root, the simplest path is to run `sudo cipi-local uninstall` so the trust/resolver/port changes are cleaned up automatically. Otherwise follow the printed manual steps (they include your TLD and the CA fingerprint so the leftover CA stays identifiable). See [Elevation & Privileges](../guide/elevation.md).

## Confirmation & non-interactive use

You'll be asked to confirm before anything is removed. Pass `--yes` (`-y`) to skip the prompt in scripts. With no TTY and no `--yes`, the command refuses rather than destroying anything silently.

## Platform support

Full uninstall is supported on **macOS** and **Linux**. The desktop app itself (the `.app` / `.deb` / `.pkg.tar.zst` / `.rpm`) is removed the usual way for your platform - drag to Trash on macOS, or `sudo apt purge cipi-local` (Debian/Ubuntu) / `sudo pacman -R cipi-local` (Arch) / `sudo dnf remove cipi-local` (Fedora) on Linux.

## See also

- [Elevation](elevation.md) - the `elevate` / `unelevate` changes that the full uninstall reverts under `sudo`.
- [PHP](php.md) and [Tooling](tooling.md) - the component `uninstall php` / `uninstall tool` forms.
- [Getting Started → Uninstall](../guide/getting-started.md#uninstall).
