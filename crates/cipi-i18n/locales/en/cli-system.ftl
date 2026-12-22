### Cipi CLI update, uninstall and elevate output (keys: cli-system-*).

## Shared step outcomes

cli-system-step-ok = ok
cli-system-step-failed = failed
cli-system-step-skipped = skipped (not configured)
cli-system-step-failed-exit = failed (exit { $code })
cli-system-step-failed-signal = failed (terminated by signal)
cli-system-helper-exited = cipi-helper exited { $code }
cli-system-helper-killed = cipi-helper was killed by a signal
cli-system-helper-exit-short = cipi-helper exit { $code }
cli-system-helper-killed-short = cipi-helper was killed

## cipi-local update --yes

cli-system-update-verification-failed = update verification failed: { $error }
cli-system-update-unknown-kind = unknown staged artifact kind from the daemon
cli-system-update-applied-restarting = update applied; Cipi is restarting
cli-system-update-failed = update failed: { $error }
cli-system-update-kind-headless-daemon = this cipi-local belongs to a different install than the daemon (a headless install); run the headless install's `cipi-local update --yes` instead
cli-system-update-kind-desktop-daemon = this cipi-local is a headless install but the daemon belongs to the desktop app; use the desktop app's updater instead
cli-system-update-daemon-restart-reported = daemon restart reported: { $error } (it may auto-start)
cli-system-update-applied-daemon-restarted = update applied; the daemon restarted on the new version
cli-system-update-applied-daemon-stopped = update applied; the daemon isn't running and will use the new version when it next starts
cli-system-update-installed-restart-failed = the update is installed, but restarting the daemon failed: { $error }. Run `cipi-local restart daemon` to load the new version
cli-system-update-daemon-dir-mismatch = the running daemon is from { $daemon_dir }, a different install than this cipi-local ({ $own_dir }); run that install's `cipi-local update --yes` instead. Nothing was changed
cli-system-update-service-dir-mismatch = the daemon service runs { $cipid }, from a different install than this cipi-local ({ $dir }); run that install's `cipi-local update --yes` instead. Nothing was changed
cli-system-update-port-capability-reset = the update reset the port capability on cipid; to bind 80/443 again, run `sudo { $dir }/cipi elevate ports`, then `{ $dir }/cipi restart daemon`
cli-system-update-no-boot-id = the daemon did not report a boot id, so the restart can't be confirmed
cli-system-update-not-in-applications = Cipi must be in /Applications to self-update (it is at { $path }); move it there first
cli-system-update-dir-not-writable = { $path } is not writable by you; elevated self-update is not yet wired — reinstall from the .dmg
cli-system-update-not-package-install = { $path } is not a package install (expected under /usr/bin); refusing to install a system package from here. If this is a headless install, reinstall it with the install script
cli-system-update-in-progress = another update of { $path } is in progress; nothing was changed
cli-system-update-pkexec-failed = privileged install (pkexec) failed or was cancelled

## cipi-local uninstall

cli-system-uninstall-unix-only = `cipi-local uninstall` (full) is only supported on Unix (macOS/Linux)
cli-system-uninstall-aborted = aborted — nothing was changed.
cli-system-uninstall-daemon-job-failed = could not remove the headless daemon job: { $error }. Nothing else was removed; fix that and re-run `cipi-local uninstall`
cli-system-uninstall-residue-system-changes = system changes from `cipi-local elevate` (CA trust, DNS resolver, ports) — see the manual steps printed above
cli-system-uninstall-removed-path-entry = removed PATH entry from { $path }
cli-system-uninstall-removed = removed { $path }
cli-system-uninstall-removed-symlink = removed symlink { $path }
cli-system-uninstall-no-passwd-entry = cannot resolve the invoking user (uid { $uid }) — no passwd entry
cli-system-uninstall-no-home = cannot resolve your home directory ($HOME is unset)
cli-system-uninstall-no-helper = could not locate cipi-helper to revert system changes: { $error }
cli-system-uninstall-step-remove-ca = remove the CA from the system trust store
cli-system-uninstall-step-remove-resolver = remove the *.{ $tld } DNS resolver entry
cli-system-uninstall-resolver-scan-failed = couldn't list Cipi's resolver files, so only the configured TLD's resolver was removed: { $error }
cli-system-uninstall-step-remove-forwarder = remove the port forwarder
cli-system-uninstall-step-remove-lan-forwarder = remove the LAN port forwarder
cli-system-uninstall-step-remove-daemon-job = remove the headless daemon job
cli-system-uninstall-residue-ca-unknown = a Cipi CA may remain in the system trust store (its cert was not on disk to identify it) — remove it manually: { $hint }
cli-system-uninstall-system-job-refusal = the daemon is registered as a system launchd job; run `sudo { $cipi } uninstall`
cli-system-uninstall-linger-note = note: linger was left enabled for { $user }; turn it off with `sudo loginctl disable-linger { $user }` if nothing else needs it
cli-system-uninstall-residue-user-service = stopping and disabling the Cipi user service ({ $error })
cli-system-uninstall-residue-deb = system-installed binaries (a .deb install) — remove with: sudo apt purge cipi
cli-system-uninstall-residue-system-binaries = binaries in a system path — remove them with your package manager
cli-system-uninstall-needs-confirmation = refusing to uninstall without confirmation — re-run with --yes to proceed non-interactively.
cli-system-uninstall-confirm-prompt = Proceed with uninstalling Cipi? Type 'yes' to confirm:
cli-system-uninstall-header = This will uninstall Cipi for user '{ $user }'. It removes:
cli-system-uninstall-item-config = config:  { $path }
cli-system-uninstall-item-data = data:    { $path }  (certs, installed PHP versions, tools, downloads)
cli-system-uninstall-item-cache = cache:   { $path }
cli-system-uninstall-item-path-entry = the Cipi PATH entry from your shell startup files
cli-system-uninstall-item-service = the Cipi daemon service and the cipi-local / cipid / cipi-helper / cipi-forward binaries
cli-system-uninstall-item-system = system changes from `cipi-local elevate` (CA trust, DNS resolver, ports)
cli-system-uninstall-ca-hint-macos = open Keychain Access → System and delete the 'Cipi Local CA' certificate
cli-system-uninstall-ca-hint-linux = remove Cipi's CA from your trust anchors, then `sudo update-ca-certificates --fresh` (or `update-ca-trust`)
cli-system-uninstall-warning-not-root = WARNING: not running as root (sudo).
cli-system-uninstall-warning-body =
    The system-level changes from `cipi-local elevate` need root to revert, and they
    CANNOT be reverted after Cipi is uninstalled (the binary will be gone).
    They will be left in place. Either abort and re-run as `sudo cipi-local uninstall`,
    or remove them manually afterwards:
cli-system-uninstall-manual-ca = CA trust: { $hint }
cli-system-uninstall-ca-fingerprint = Cipi CA SHA-256 fingerprint: { $fingerprint }
cli-system-uninstall-manual-ports-linux = ports:    the setcap grant is dropped automatically when cipid is deleted
cli-system-uninstall-done = Cipi has been uninstalled.
cli-system-uninstall-done-with-leftovers = Cipi has been uninstalled, with some leftovers to handle manually:
cli-system-uninstall-open-new-terminal = Open a new terminal so the PATH change takes effect.

## cipi-local elevate

cli-system-elevate-unix-only = elevate is only supported on Unix (macOS/Linux)
cli-system-elevate-needs-root = elevate must run as root — try: sudo cipi-local elevate
cli-system-elevate-failed = failed: { $error }
cli-system-elevate-browser-trust = Browser trust (Brave / Chrome / Firefox)
cli-system-elevate-certutil-missing = certutil not found - browsers were not updated.
cli-system-elevate-certutil-install = install it, then re-run `sudo cipi-local elevate trust`:
cli-system-elevate-browser-removed = removed from { $succeeded }/{ $attempted } browser store(s).
cli-system-elevate-browser-none = no browser certificate store found yet - launch your browser once, then re-run `sudo cipi-local elevate trust`.
cli-system-elevate-browser-trusted = trusted in { $succeeded }/{ $attempted } browser store(s).
cli-system-elevate-browser-unexpected = unexpected response updating browser trust: { $response }
cli-system-elevate-browser-unreachable = could not reach the daemon to update browser trust (is it running?).
cli-system-elevate-caps-not-dropped = capabilities can't be dropped automatically.
cli-system-elevate-caps-manual = run manually if desired: sudo setcap -r { $cipid }
cli-system-elevate-restart-for-ports = restart the Cipi daemon (as your user) for 80/443 to take effect.
cli-system-elevate-setcap-reset-note = note: package upgrades reset setcap — re-run `elevate ports` then.
cli-system-elevate-forwarder-live = the port forwarder is live now; no daemon restart needed.
cli-system-elevate-redirects-drop-port = secure sites' HTTP→HTTPS redirects will drop the :{ $port } port within a few seconds.
cli-system-elevate-forwarder-not-reaching = installed, but ports 80/443 aren't reaching Cipi yet; if another web server (Apache, nginx, Valet) holds 80/443, stop it and re-run `sudo cipi-local elevate ports`; see `cipi-local doctor`
cli-system-elevate-lan-forwarder-live = the LAN port forwarder is live now; other devices can reach 80/443 on { $ip }.
cli-system-elevate-your-lan-ip = your LAN IP
cli-system-elevate-skipped-unsupported = skipped (unsupported on this host)
cli-system-elevate-linux-resolver-needs = Linux resolver setup requires systemd-resolved, or NetworkManager with dnsmasq and nmcli installed.
cli-system-elevate-helper-exited = cipi-helper exited with status { $code }
cli-system-elevate-helper-signal = cipi-helper was terminated by a signal
cli-system-elevate-dns-health-unknown = could not verify Cipi's DNS health before resolver elevation: { $error }
cli-system-elevate-dns-unbound = Cipi isn't serving DNS because it couldn't bind port { $port } — free that port or change dns_port, then restart Cipi before elevating the resolver
cli-system-elevate-ports-no-revert = ports cannot be reverted
cli-system-elevate-no-web-ports-fallback = Cipi isn't serving any web ports yet (it couldn't bind them) — set working fallback ports and restart before elevating
cli-system-elevate-lan-no-revert = lan needs no revert on Linux (setcap stays; run `cipi-local lan disable`)
cli-system-elevate-no-web-ports = Cipi isn't serving any web ports yet — set working ports and restart before elevating
cli-system-elevate-lan-ip-unknown = LAN IP unknown — run `cipi-local lan enable` (and check `cipi-local lan status`) first
cli-system-elevate-ports-remedy = restart it (`cipi-local restart daemon`) so it binds its rootless ports, then re-run `sudo cipi-local elevate ports`; if LAN mode is on, also re-run `sudo cipi-local elevate lan`
cli-system-elevate-lan-remedy = restart it (`cipi-local restart daemon`) so it binds its rootless ports, then re-run `sudo cipi-local elevate lan` (and `sudo cipi-local elevate ports` if the host redirect has not been refreshed since the restart)
cli-system-elevate-needs-user-account = run elevate via sudo (or the app) from your user account
cli-system-elevate-declined-trust = cipi-helper declined: it refused to remove a certificate it couldn't confirm is Cipi's (or the input failed validation)
cli-system-elevate-declined = cipi-helper declined: the request failed validation (see its message above)
cli-system-elevate-legacy-ports-removed = the old pf port redirect was removed; run `sudo cipi-local elevate ports` to restore 80/443 on this Mac
cli-system-elevate-legacy-lan-removed = the old pf LAN redirect was removed; run `sudo cipi-local elevate lan` to restore LAN access on 80/443
cli-system-elevate-privileged-port-held = the daemon is holding a privileged port directly (http { $http }, https { $https }); { $remedy }
cli-system-elevate-describe-trust = trusting the local CA in the system store
cli-system-elevate-describe-untrust = removing the local CA from the system store
cli-system-elevate-describe-resolver = routing *.{ $tld } → { $addr }
cli-system-elevate-describe-resolver-restore = restoring your previous *.{ $tld } resolver (or removing Cipi's route if none was backed up)
cli-system-elevate-describe-resolver-remove = removing the *.{ $tld } route
cli-system-elevate-describe-setcap = granting cap_net_bind_service to cipid
cli-system-elevate-describe-noop = (no-op)
cli-system-elevate-describe-forwarder = installing the launchd port forwarder 80→{ $http }, 443→{ $https }
cli-system-elevate-describe-forwarder-remove = removing the port forwarder
cli-system-elevate-describe-lan-setcap = granting cap_net_bind_service to cipid (same as ports)
cli-system-elevate-describe-lan-forwarder = installing the launchd LAN port forwarder 80→{ $http }, 443→{ $https }
cli-system-elevate-describe-lan-forwarder-remove = removing the LAN port forwarder
cli-system-elevate-start-daemon-first = start the Cipi daemon first, then re-run
cli-system-elevate-no-current-exe = cannot resolve current exe: { $error }
cli-system-elevate-exe-no-parent = current exe has no parent directory
cli-system-elevate-stat-failed = cannot stat { $path }: { $error }
cli-system-elevate-run-failed = cannot run { $path }: { $error }
cli-system-elevate-not-owned = { $path } is not owned by uid { $uid }; refusing to trust it
cli-system-elevate-world-writable = { $path } is group/world-writable; refusing to trust it

cli-system-tld-needs-root = changing the TLD edits system DNS settings and must run as root, try: sudo cipi-local tld set <name>
cli-system-tld-reset-needs-root = changing the TLD edits system DNS settings and must run as root, try: sudo cipi-local tld reset
cli-system-tld-invalid = “{ $tld }” isn't a valid TLD: use a single label of letters, digits and hyphens
cli-system-tld-public = .{ $tld } is a public top-level domain; pick a private name such as cipi
cli-system-tld-reserved = .{ $tld } is a special-use name that browsers and resolvers don't treat as a normal TLD; pick another name
cli-system-tld-numeric = .{ $tld } looks like a number, so browsers would read site names under it as IP addresses; pick a name with letters
cli-system-tld-punycode = .{ $tld } is an IDNA (xn--) name, which Cipi doesn't support; pick a plain name such as cipi
cli-system-tld-checking = checking that Cipi can switch to .{ $tld }
cli-system-tld-install = routing *.{ $tld } to Cipi's DNS responder ({ $addr })
cli-system-tld-uninstall = removing the resolver for *.{ $tld }
cli-system-tld-commit = switching Cipi to .{ $tld } and restarting it
cli-system-tld-done = Cipi now serves sites on *.{ $tld }. Run `cipi-local doctor` to check name resolution.
cli-system-tld-restart-unconfirmed = Cipi switched to .{ $tld } but its restart wasn't confirmed ({ $cause }); run `cipi-local doctor`
cli-system-tld-outcome-unknown = the daemon stopped answering after the switch, so whether the TLD changed is unknown; run `cipi-local doctor`
cli-system-tld-rolling-back = rolling back to .{ $tld }
cli-system-tld-rolled-back = nothing changed: Cipi still serves .{ $tld }
cli-system-tld-rollback-incomplete = the rollback didn't fully complete; run `cipi-local doctor`, then `sudo cipi-local elevate resolver`
cli-system-tld-busy = another TLD change is already running; wait for it to finish, then try again
cli-system-tld-lock-failed = couldn't take the TLD change lock { $path }: { $error }
cli-system-tld-lock-unsafe = refusing to use the TLD change lock { $path }: it isn't a regular file owned by root
cli-system-tld-interrupted = interrupted: finishing or rolling back the TLD change, please wait
cli-system-tld-stage-timeout = the daemon did not answer within { $seconds } seconds
cli-system-tld-already-switched = the daemon already serves .{ $tld }, so nothing is rolled back
