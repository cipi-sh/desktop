# Status & Diagnostics

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local ping` | Check that the daemon is alive (prints `pong`). | `cipi-local ping` |
| `cipi-local status` | Show a snapshot of daemon, proxy, DNS, ports, CA, and PHP health. | `cipi-local status` |
| `cipi-local doctor` | Diagnose common problems and report findings. | `cipi-local doctor` |
| `cipi-local doctor fix` | Attempt safe, unprivileged repairs (e.g. restart a crashed FPM pool). | `cipi-local doctor fix` |

```sh
cipi-local ping            # pong, if the daemon is up
cipi-local status          # one-screen health snapshot
cipi-local doctor          # report problems and remedies
cipi-local doctor fix      # apply safe automatic fixes, then list what still needs you
```

`cipi-local status` reports the daemon PID, uptime and RSS, version, TLD, the bound HTTP/HTTPS ports (flagging rootless fallback or an active macOS port forwarder), the DNS responder address, CA trust state and path, resolver install state, load average, site counts, and a per-version PHP pool listing (state, PID, listen socket, RSS, available update).

`cipi-local doctor` prints each finding with a severity mark (`✓` ok, `⚠` warn, `✗` fail), a detail line, and a `→` remedy where one exists. `cipi-local doctor fix` first lists what it applied, then what still needs manual attention.

One such finding is `DomainShadowed` (a `Warn`): two sites claim the same domain, so one site's apex is shadowed by the other. The remedy is to `cipi-local domain remove` the duplicate or `cipi-local domain primary` the shadowed site onto a free domain.

> [!NOTE]
> **Exit codes for diagnostics**
>
> `cipi-local doctor` (and `cipi-local doctor fix`) exit `1` if any finding is `Fail` severity, otherwise `0`. A `Warn` alone does **not** fail the exit code. This holds in both human and `--json` modes, so doctor is safe to use in CI gates.
>
> If the daemon is unreachable, `cipi-local doctor` is special-cased: instead of the generic "daemon unreachable" error, it surfaces a synthetic `Daemon not running` **Fail** finding and exits `1`, so a down daemon shows up as a doctor failure, consistently across `--json` and the exit code.

See the [Diagnostics guide](../guide/diagnostics.md) for an explanation of each check.
