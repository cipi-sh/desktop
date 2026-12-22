# Self-Update

The bare `cipi-local update` command (no subcommand) checks for, and optionally
installs, a newer version of Cipi itself. `cipi-local update php` is a different
command that updates an installed PHP version - see [PHP](php.md).

| Command | Description |
| --- | --- |
| `cipi-local update` | Check for a newer Cipi on your configured channel and report it. Installs nothing. |
| `cipi-local update --yes` | Check, then download, verify, and install the update, and restart the daemon. |
| `cipi-local update --edge` / `--stable` | Check (or, with `--yes`, apply) against the edge or stable channel for this run. |
| `cipi-local update --edge --yes` / `--stable --yes` | Also persist the given channel as your saved default. |
| `cipi-local update --yes --force` | Allow a downgrade (e.g. moving from a newer pre-release back to stable). |

```sh
cipi-local update                    # check only, using your saved channel
cipi-local update --edge              # check against edge, without changing your saved channel
cipi-local update --yes               # check and install on your saved channel
cipi-local update --edge --yes        # switch to (and install from) the edge channel
```

## Channels

Cipi ships two release channels, persisted as `update_channel` in
[`cipi.toml`](../configuration.md) (`"stable"` by default):

- **`stable`** - the highest released version that isn't a pre-release.
- **`edge`** - the highest released version including pre-releases / release
  candidates.

`--edge`/`--stable` override the saved channel **for this invocation only**.
Add `--yes` and the override also becomes the new saved default - a
check-only run (no `--yes`) never touches your saved preference, but prints a
reminder that it's showing a channel other than the one it will use next time.

The stable channel never installs a **downgrade**: if you're running a
pre-release that is already newer than the latest stable, `cipi-local update --yes`
(without `--edge`) reports you're ahead of stable and stays put. `--force`
(which requires `--yes`) is the escape hatch for that case, though an
automated downgrade isn't implemented yet - it currently just says so.

## What `--yes` does

1. Persists the channel override, if `--edge`/`--stable` was given.
2. Asks the daemon to check the channel (`cipi_ipc::Request::CheckUpdate`). If
   nothing is available, it reports and exits `0` - no download happens.
   If the update server's data doesn't match its signature (for example a CDN
   edge that hasn't caught up with a release yet), it reports that it couldn't
   verify the update information and exits `1` without downloading anything.
   Try again in a few minutes.
3. Otherwise asks the daemon to download and verify the target release's
   artifact (`Request::StageUpdate`): the daemon fetches the platform-specific
   asset (macOS `.app.tar.gz`, Linux `.deb`/`.pkg.tar.zst`/`.rpm`, or the
   `.headless.tar.gz` for a [headless install](../guide/headless.md)), checks its
   SHA-256 against the release's `SHA256SUMS` manifest, and verifies a
   detached minisign signature (the `<artifact>.minisig` asset, with a legacy
   `<artifact>.sig` accepted as a fallback) against an embedded public key.
4. Re-verifies the signature a second time locally (closing the window
   between the daemon's verify and the install), then installs the artifact
   and restarts the daemon so it comes back up on the new version.

`--yes` is not compatible with `--json` - the apply path is interactive
progress output, not a single structured response.

> [!WARNING]
> **Where Cipi must live**
>
> On macOS, the desktop app only self-updates when it is installed at
> `/Applications/Cipi.app` and that location is writable by you. Installs
> elsewhere (e.g. a dev build) are rejected with a clear error rather than
> silently failing. A [headless install](#headless-installs) has no app bundle
> and updates its binaries in place, wherever you installed them.

## Headless installs

A [headless install](../guide/headless.md) is recognised by the
`cipi-install-receipt` file next to its binaries. The daemon reads it and
stages the headless tarball for your platform
(`Cipi_<OS>_<Arch>_v<ver>.headless.tar.gz`) instead of the desktop app's
package, with the same SHA-256 and minisign checks. The CLI then:

1. Takes the install directory's update lock (a second update running at the
   same time stops without changing anything), copies the tarball into a
   staging directory inside your install directory, checks the copy's
   signature again, and unpacks that copy. It then checks the result holds the
   required files (`cipi-local`, `cipid`, `cipi-helper`, `cipi-forward` on macOS,
   and a receipt that says `headless`). Extra files a newer release adds are
   accepted and installed too, as long as each is a plain regular file
   directly inside `cipi-local/` named `cipi-local-` followed by at least one more
   character, using only ASCII letters, digits, `.`, `_` and `-`, and not
   containing `.cipi-old-` (reserved for backups). Anything else (symlinks,
   directories, hidden or nested names, other characters) rejects the whole
   archive.
2. Replaces each file with an atomic rename, keeping a backup until every file
   is in place; if any step fails, the files already replaced are restored
   and any newly added ones removed. If a restore itself fails, the error
   says so and names the backup files left on disk.
3. Restarts the daemon: on Linux through the `cipi-local` systemd user service (or a
   stop/start fallback), on macOS with an in-place restart, the same as
   `cipi-local restart daemon`, since the system LaunchDaemon can't be restarted
   without root. If the daemon isn't running, the new version starts with it
   next time. If the restart fails, the command exits `1` and says the new
   files are installed (nothing is rolled back); run `cipi-local restart daemon` to
   load them.

No `sudo` is needed: the install directory is yours. On Linux, replacing
`cipid` drops its port capability. If you use ports 80/443, run
`sudo ~/.cipi/bin/cipi-local elevate ports` and then `~/.cipi/bin/cipi-local restart daemon`
afterwards: the capability only applies when `cipid` next starts. If you
installed somewhere else with `CIPI_INSTALL_DIR`, use that directory's `cipi-local`
in both commands. The updater prints both commands with your install's path
when `cipid` had the capability, or when `getcap` can't tell.

The CLI also refuses, before changing anything, when the daemon belongs to a
different headless install than the `cipi-local` you ran: either the running daemon
reports a different directory with the staged update, or the registered
daemon service (the systemd unit's `ExecStart=`, or the macOS LaunchDaemon's
program) runs a `cipid` from a different directory. Updating this install's
files would leave that daemon on its old version.

The CLI refuses to apply an update that belongs to the other kind of install:
a desktop app `cipi-local` talking to a headless daemon is told to run the headless
install's `cipi-local update --yes`, and a headless `cipi-local` talking to the desktop
app's daemon is told to use the app's updater. On Linux, the package paths
(`dpkg`/`pacman`/`rpm`) also refuse to run unless `cipi-local` itself lives where a
package puts it: `/usr/bin/cipi-local`, or the Debian package's `/usr/lib/<dir>/cipi`
fallback. A tarball install never pulls in the desktop package. A receipt
Cipi can't read or doesn't recognise is an error, not a fallback: reinstall with the
[install script](../guide/headless.md#install).

## Platform support

| Platform | Install mechanism |
| --- | --- |
| macOS (Apple Silicon) | Extracts the `.app.tar.gz`, swaps it into `/Applications`, restarts the daemon via `launchctl kickstart -k`. |
| Linux (`.deb` build) | Reinstalls via `dpkg -i`, elevated with `pkexec` if needed; restarts the daemon via `systemctl --user restart` (or a stop/start fallback with no systemd user instance). |
| Linux (Arch `.pkg.tar.zst` build) | Reinstalls via `pacman -U`, same elevation and restart path as the `.deb` build. |
| Linux (Fedora `.rpm` build) | Reinstalls via `rpm -U --oldpackage`, same elevation and restart path as the `.deb` build. |
| Headless install (Linux x86-64/arm64, macOS Apple Silicon) | Swaps the binaries from the `.headless.tar.gz` in place, no elevation; restarts the daemon as described [above](#headless-installs). |
| Intel macOS, other platforms | No self-update artifact is published; `cipi-local update` reports nothing available. |

## See also

- [PHP](php.md) - the unrelated `cipi-local update php [VERSION]` command.
- [Configuration Reference](../configuration.md) - the persisted `update_channel` key.
- cipi-update - the channel-resolution and artifact-selection/verification logic.
- cipi-service-ctl - the daemon restart step of the applier.
- [Daemon control](daemon.md) - the separate `cipi-local restart daemon` command.
