### Daemon (cipid) tools messages (keys: daemon-*).

daemon-tools-error-download = Download fehlgeschlagen: { $detail }
daemon-tools-error-integrity = Integritätsprüfung fehlgeschlagen: { $detail }
daemon-tools-error-unpack = Entpacken fehlgeschlagen: { $detail }
daemon-tools-error-unsupported-host = { $tool } ist für diese Plattform nicht verfügbar
daemon-tools-error-needs-php = { $tool } (erfordert ein installiertes PHP) ist für diese Plattform nicht verfügbar
daemon-tools-error-needs-composer = { $tool } (installiere zuerst Composer) ist für diese Plattform nicht verfügbar
daemon-tools-error-unknown = unbekanntes Werkzeug { $id }

daemon-tools-installing = { $tool } wird installiert…
daemon-tools-installed = { $tool } installiert
daemon-tools-install-error = Fehler: { $error }
daemon-tools-fetching-release = Release-Infos für { $tool } werden abgerufen…
daemon-tools-downloading = { $asset } wird heruntergeladen…
daemon-tools-installed-version = { $tool } { $version } installiert
daemon-tools-extracting = Wird entpackt…

daemon-tools-node-resolving = Node { $selector } wird ermittelt
daemon-tools-node-downloading = { $asset } wird heruntergeladen
daemon-tools-node-verifying = SHA-256 wird geprüft
daemon-tools-node-unpacking = Wird entpackt

daemon-tools-rustup-no-home = dein Home-Verzeichnis kann nicht ermittelt werden
daemon-tools-rustup-updating = Stabile Rust-Toolchain wird mit { $rustup } aktualisiert…
daemon-tools-rustup-init-missing = rustup-init ist fertig, aber { $path } fehlt
daemon-tools-rustup-downloading-init = rustup-init wird heruntergeladen…
daemon-tools-rustup-verifying = Wird geprüft…
daemon-tools-rustup-running-init = rustup-init wird ausgeführt (stable, Standardprofil)…

daemon-tools-go-missing = Go ist nicht installiert. Laravel Go braucht Go { $min } oder neuer: Führe `cipi-local install tool go` aus oder klicke in Cipis Werkzeugen auf der Go-Karte auf „Installieren“.
daemon-tools-go-path-unknown = Cipi konnte den PATH deiner Login-Shell nicht lesen und kann daher nicht sagen, welches Go die Site nutzen wird. Laravel Go braucht { $min } oder neuer; `cipi-local install tool go` installiert eines, das immer Vorrang hat.
daemon-tools-go-version-unknown = Cipi konnte die Version des Go unter { $path } nicht lesen. Laravel Go braucht { $min } oder neuer; falls die Site nicht startet, führe `cipi-local install tool go` aus.
daemon-tools-go-managed-too-old = Cipis Go { $version } ist älter als { $min }, das Laravel Go braucht. Führe `cipi-local install tool go` aus, um es zu aktualisieren (oder nutze „Aktualisieren“ in der Go-Zeile in Cipis Werkzeugen, sobald dort ein Update angezeigt wird).
daemon-tools-go-external-too-old = Go { $version } unter { $path } installiert, benötigt wird { $min } oder neuer. Führe `cipi-local install tool go` aus oder klicke in Cipis Werkzeugen auf der Go-Karte auf „Go installieren“; Cipis Go steht im PATH davor.
daemon-tools-go-create-fix = klicke unter „Neue Site“ oder in den Werkzeugen auf „Go installieren“, oder führe `cipi-local install tool go` aus.
daemon-tools-go-create-missing = Go ist nicht installiert. Laravel Go braucht Go { $min } oder neuer: Klicke unter „Neue Site“ oder auf der Go-Karte in den Werkzeugen auf „Go installieren“, oder führe `cipi-local install tool go` aus.
daemon-tools-go-create-path-unknown = Cipi konnte den PATH deiner Login-Shell nicht lesen, um Go zu finden. Laravel Go braucht { $min } oder neuer: { $fix }
daemon-tools-go-create-version-unknown = Cipi konnte die Version des Go unter { $path } nicht lesen. Laravel Go braucht { $min } oder neuer: { $fix }
daemon-tools-go-create-managed-too-old = Go { $version } installiert, benötigt wird { $min } oder neuer: Klicke unter „Neue Site“ auf „Go aktualisieren“, nutze „Aktualisieren“ in der Go-Zeile in Cipis Werkzeugen, oder führe `cipi-local install tool go` aus.
daemon-tools-go-create-external-too-old = Go { $version } unter { $path } installiert, benötigt wird { $min } oder neuer: Klicke unter „Neue Site“ oder in den Werkzeugen auf „Go installieren“ (Cipis Go steht im PATH davor), oder führe `cipi-local install tool go` aus.

daemon-tools-laravel-cli-version-mismatch = die heruntergeladene Laravel CLI meldet Version { $reported }, erwartet wurde { $version }
daemon-tools-laravel-cli-install-failed = Laravel CLI konnte nicht installiert werden: { $error }
daemon-tools-laravel-cli-go-fix = klicke unter „Neue Site“ auf „Laravel CLI aktualisieren“, oder führe `cipi-local install tool laravel-cli` aus (oder nutze „Aktualisieren“ in der Laravel-CLI-Zeile in Cipis Werkzeugen, sobald dort ein Update angezeigt wird).
daemon-tools-laravel-cli-too-old = Laravel CLI { $version } installiert, für Laravel Go wird { $min } oder neuer benötigt: { $fix }
daemon-tools-laravel-cli-version-unknown = Cipi konnte die Version der Laravel CLI nicht lesen. Laravel Go braucht { $min } oder neuer: { $fix }

daemon-adminer-not-installed = Adminer ist nicht installiert. Führe `cipi-local install tool adminer` aus oder klicke in Cipis Werkzeugen auf der Adminer-Karte auf „Installieren“.
daemon-adminer-not-routed = Adminer ist installiert, aber Cipi konnte die Dateien, die es zum Ausliefern braucht, nicht schreiben (siehe Daemon-Log). Installiere es mit `cipi-local install tool adminer` neu.
daemon-adminer-files-failed = Adminer wurde heruntergeladen, aber Cipi konnte die Dateien, die es zum Ausliefern braucht, nicht schreiben (siehe Daemon-Log), deshalb wird es noch nicht ausgeliefert. Führe `cipi-local install tool adminer` aus, um es erneut zu versuchen.
daemon-adminer-domain-in-use = { $domain } wird von { $owner } verwendet, deshalb wird Adminer dort nicht ausgeliefert. Gib Adminer mit `cipi-local adminer domain <domain>` oder in der Adminer-Zeile in Cipis Werkzeugen eine andere Domain.
daemon-adminer-php-missing = Adminer läuft mit deiner Standard-PHP-Version ({ $php }), die nicht installiert ist. Installiere sie mit `cipi-local install php { $php }`.
daemon-adminer-invalid-database = ungültiger Datenbankname { $name }: { $detail }
daemon-adminer-unreachable = Cipis Web-Proxy läuft nicht oder .{ $tld }-Namen werden nicht aufgelöst, deshalb kann Adminer nicht geöffnet werden. Führe `cipi-local doctor` aus, um den Grund zu sehen.
daemon-web-tool-invalid-domain = { $domain } kann nicht als Domain für ein Web-Tool verwendet werden: { $detail }
daemon-web-tool-wildcard-domain = die Domain eines Web-Tools kann keine Wildcard sein
daemon-web-tool-domain-claimed = { $domain } wird bereits von { $owner } verwendet. Wähle eine Domain, die keine Site und kein Proxy nutzt.
