# Elevation

`elevate` and `unelevate` perform one-shot OS-level privilege setup and must be run with `sudo`. Unlike every other command, they do **not** map to a single IPC request: the CLI fetches read-only facts from your running daemon, then spawns the audited `cipi-helper` for each privileged operation. (Attempting to route them over IPC is an explicit usage error.)

| Command | Description |
| --- | --- |
| `sudo cipi-local elevate [TARGET]` | Grant cipi-local OS-level privileges. No target = grant all. |
| `sudo cipi-local unelevate [TARGET]` | Revert what `elevate` configured. No target = revert all. |

## Targets

| Target | Description |
| --- | --- |
| `trust` | Trust the local CA in the OS system store. |
| `resolver` | Route `*.<tld>` queries to cipi-local's DNS responder. |
| `ports` | Allow the daemon to bind privileged ports 80/443. |
| `lan` | Reach 80/443 from **other devices** on the LAN (see [LAN sharing](lan.md)). |

```sh
sudo cipi-local elevate            # grant all three, in order: trust -> resolver -> ports
sudo cipi-local elevate trust      # just trust the local CA
sudo cipi-local elevate resolver   # just route *.test to the cipi-local DNS responder
sudo cipi-local elevate ports      # just allow binding 80/443
sudo cipi-local elevate lan        # allow LAN devices to reach 80/443 (after `cipi-local lan enable`)
sudo cipi-local unelevate          # revert everything
sudo cipi-local unelevate trust    # just untrust the CA
sudo cipi-local unelevate lan      # remove the LAN port forwarder (macOS)
```

With no target, `elevate`/`unelevate` apply **only** the core three in the order `trust -> resolver -> ports`. `lan` is separate and opt-in - it is **not** part of the no-target "all", and you run it only after `cipi-local lan enable`, so `unelevate` with no target does not remove the LAN redirect. A full [`cipi-local uninstall`](uninstall.md) does additionally tear down the LAN port forwarder, so nothing is left behind after a complete uninstall.

> [!WARNING]
> **Platform differences**
>
> - **Linux:** `ports` is a one-time `setcap cap_net_bind_service` grant on `cipid`. After granting it, restart the daemon for 80/443 to take effect. There's no clean reverse operation, so `unelevate ports` only prints the manual `setcap -r` command rather than running it. Package upgrades reset `setcap`, so re-run `elevate ports` afterwards. `lan` reuses the same `setcap` grant (a wildcard bind needs the same capability), so on Linux `elevate lan` is equivalent to `elevate ports`.
> - **macOS:** `ports` installs two root-owned LaunchDaemons (`sh.cipi.forward.http` / `sh.cipi.forward.https`) so launchd listens on `127.0.0.1:80`/`443` and starts the `cipi-forward` relay as your user, carrying 80 to the daemon's rootless HTTP port and 443 to its HTTPS port. It's live immediately (no daemon restart), survives reboots, and `unelevate ports` removes it. Run it via `sudo` from your own account, not a root login. Afterwards it checks that port 80 reaches Cipi and, if not, tells you to stop any other web server (Apache, nginx, Valet) and re-run. `lan` installs a **separate** pair (`sh.cipi.lan.forward.http` / `sh.cipi.lan.forward.https`) on `0.0.0.0:80`/`443` so other devices reach 80/443; it requires `ports` as a prerequisite for on-host access, and `unelevate lan` removes just the LAN pair.
> - **Upgrading on macOS:** older versions used a `pf` redirect. Every macOS `elevate`/`unelevate` of `ports` or `lan` also removes that legacy pf state (for both the loopback and LAN redirects; `elevate` does this only once the new forwarders are running, so a failed `elevate` leaves it in place), so re-run `sudo cipi-local elevate ports` once after upgrading, plus `sudo cipi-local elevate lan` if you used LAN access. If a run removes an old redirect it doesn't replace (for example `elevate lan` removing the old loopback redirect), the CLI tells you which command restores it. See [Elevation & Privileges](../guide/elevation.md#ports) for the details and manual removal commands.
>
> On a host where a target isn't supported (for example `resolver` without systemd-resolved or NetworkManager), that step is **skipped**, not failed, and guidance is printed. NetworkManager support requires `dnsmasq` and `nmcli`.

`sudo cipi-local uninstall` reverts all three of these (it runs the same `unelevate`) as part of removing cipi-local entirely - see [Uninstall](uninstall.md). When removing a CA from the trust store, `cipi-helper` first confirms the matched certificate is Cipi's own (Subject CN `Cipi Local CA`) and refuses otherwise, so a mistaken fingerprint can't delete an unrelated trusted root.

## Changing the TLD

`cipi-local tld` changes the TLD Cipi serves sites on. Like `elevate`, it must be run with `sudo`: it installs the resolver for the new TLD and removes the old one through `cipi-helper`, then has the daemon save the new TLD and restart onto it.

| Command | Description |
| --- | --- |
| `sudo cipi-local tld set <NAME>` | Serve sites on `*.<NAME>` instead of the current TLD. |
| `sudo cipi-local tld reset` | Go back to the default `.test` TLD. |

```sh
sudo cipi-local tld set cipi-local    # serve sites on *.cipi
sudo cipi-local tld reset       # back to *.test
```

`<NAME>` must be a single label, and not a public TLD (any ICANN TLD such as `com` or `dev`), `local`, `localhost`, `onion`, `invalid`, a number such as `123` or `0x1f` (browsers would read the names as IP addresses), or an `xn--` (Punycode) label. If a step fails, Cipi rolls the earlier ones back so the old TLD stays in place. If that rollback, or the final restart, can't be confirmed, the command exits with `74`: run `cipi-local doctor` to see what needs fixing. Only one change runs at a time, and Ctrl-C or a closed terminal doesn't interrupt one half-way. Project URLs and other devices are not updated; see [Changing the TLD](../guide/dns.md#changing-the-tld).

| Exit code | Meaning |
| --- | --- |
| `0` | The TLD changed and the daemon restarted onto it, including when a step failed after another run had already switched the daemon to that TLD. |
| `1` | The change was refused (including while another TLD change is running), or it failed and nothing changed or it was rolled back. |
| `2` | The name is not a valid TLD. |
| `69` | The daemon couldn't be reached, or its DNS health couldn't be read. Nothing was changed. |
| `74` | The `cipi-helper` binary couldn't be found or the TLD change lock couldn't be taken (nothing was changed), or the result needs checking: the change was saved but the restart couldn't be confirmed, the outcome is unknown, or the rollback didn't complete. Run `cipi-local doctor`. |
| `77` | Not run as root. |

The [Elevation & Privileges guide](../guide/elevation.md) explains the security model and the `cipi-helper` boundary in detail.
