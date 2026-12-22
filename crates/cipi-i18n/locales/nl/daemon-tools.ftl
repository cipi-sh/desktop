### Daemon (cipid) tools messages (keys: daemon-*).

daemon-tools-error-download = downloaden is mislukt: { $detail }
daemon-tools-error-integrity = integriteitscontrole is mislukt: { $detail }
daemon-tools-error-unpack = uitpakken is mislukt: { $detail }
daemon-tools-error-unsupported-host = { $tool } is niet beschikbaar voor dit platform
daemon-tools-error-needs-php = { $tool } (vereist een geïnstalleerde PHP) is niet beschikbaar voor dit platform
daemon-tools-error-needs-composer = { $tool } (installeer eerst Composer) is niet beschikbaar voor dit platform
daemon-tools-error-unknown = onbekende tool { $id }

daemon-tools-installing = { $tool } installeren…
daemon-tools-installed = { $tool } geïnstalleerd
daemon-tools-install-error = Fout: { $error }
daemon-tools-fetching-release = Release-info van { $tool } ophalen…
daemon-tools-downloading = { $asset } downloaden…
daemon-tools-installed-version = { $tool } { $version } geïnstalleerd
daemon-tools-extracting = Uitpakken…

daemon-tools-node-resolving = Node { $selector } opzoeken
daemon-tools-node-downloading = { $asset } downloaden
daemon-tools-node-verifying = SHA-256 verifiëren
daemon-tools-node-unpacking = Uitpakken

daemon-tools-rustup-no-home = kan je thuismap niet bepalen
daemon-tools-rustup-updating = Stabiele Rust-toolchain bijwerken met { $rustup }…
daemon-tools-rustup-init-missing = rustup-init is klaar, maar { $path } ontbreekt
daemon-tools-rustup-downloading-init = rustup-init downloaden…
daemon-tools-rustup-verifying = Verifiëren…
daemon-tools-rustup-running-init = rustup-init uitvoeren (stable, standaardprofiel)…

daemon-tools-go-missing = Go is niet geïnstalleerd. Laravel Go heeft Go { $min } of nieuwer nodig: voer `cipi-local install tool go` uit, of klik op Installeren op de Go-kaart in Tools van Cipi.
daemon-tools-go-path-unknown = Cipi kan de PATH van je loginshell niet lezen en weet dus niet welke Go de site gebruikt. Laravel Go heeft { $min } of nieuwer nodig; `cipi-local install tool go` installeert er een die altijd voorrang krijgt.
daemon-tools-go-version-unknown = Cipi kan de versie van de Go in { $path } niet lezen. Laravel Go heeft { $min } of nieuwer nodig; voer `cipi-local install tool go` uit als de site niet start.
daemon-tools-go-managed-too-old = De Go { $version } van Cipi is ouder dan { $min }, de versie die Laravel Go nodig heeft. Voer `cipi-local install tool go` uit om hem bij te werken (of gebruik Bijwerken op de Go-rij in Tools van Cipi zodra daar een update verschijnt).
daemon-tools-go-external-too-old = Go { $version } geïnstalleerd in { $path }, { $min } of nieuwer is nodig. Voer `cipi-local install tool go` uit, of klik op Go installeren op de Go-kaart in Tools van Cipi; de Go van Cipi komt dan eerder in de PATH.
daemon-tools-go-create-fix = klik op Go installeren in Nieuwe site of Tools, of voer `cipi-local install tool go` uit.
daemon-tools-go-create-missing = Go is niet geïnstalleerd. Laravel Go heeft Go { $min } of nieuwer nodig: klik op Go installeren in Nieuwe site of op de Go-kaart in Tools, of voer `cipi-local install tool go` uit.
daemon-tools-go-create-path-unknown = Cipi kan de PATH van je loginshell niet lezen om Go te vinden. Laravel Go heeft { $min } of nieuwer nodig: { $fix }
daemon-tools-go-create-version-unknown = Cipi kan de versie van de Go in { $path } niet lezen. Laravel Go heeft { $min } of nieuwer nodig: { $fix }
daemon-tools-go-create-managed-too-old = Go { $version } geïnstalleerd, { $min } of nieuwer is nodig: klik op Go bijwerken in Nieuwe site, gebruik Bijwerken op de Go-rij in Tools van Cipi, of voer `cipi-local install tool go` uit.
daemon-tools-go-create-external-too-old = Go { $version } geïnstalleerd in { $path }, { $min } of nieuwer is nodig: klik op Go installeren in Nieuwe site of Tools (de Go van Cipi komt dan eerder in de PATH), of voer `cipi-local install tool go` uit.

daemon-tools-laravel-cli-version-mismatch = de gedownloade Laravel CLI meldt versie { $reported }, verwacht was { $version }
daemon-tools-laravel-cli-install-failed = kan de Laravel CLI niet installeren: { $error }
daemon-tools-laravel-cli-go-fix = klik op Laravel CLI bijwerken in Nieuwe site, of voer `cipi-local install tool laravel-cli` uit (of gebruik Bijwerken op de Laravel CLI-rij in Tools van Cipi zodra daar een update verschijnt).
daemon-tools-laravel-cli-too-old = Laravel CLI { $version } geïnstalleerd, { $min } of nieuwer is nodig voor Laravel Go: { $fix }
daemon-tools-laravel-cli-version-unknown = Cipi kan de versie van de Laravel CLI niet lezen. Laravel Go heeft { $min } of nieuwer nodig: { $fix }

daemon-adminer-not-installed = Adminer is niet geïnstalleerd. Voer `cipi-local install tool adminer` uit, of klik op Installeren op de Adminer-kaart in Tools van Cipi.
daemon-adminer-not-routed = Adminer is geïnstalleerd, maar Cipi kon de bestanden die nodig zijn om het te serveren niet schrijven (zie het daemonlog). Installeer het opnieuw met `cipi-local install tool adminer`.
daemon-adminer-files-failed = Adminer is gedownload, maar Cipi kon de bestanden die nodig zijn om het te serveren niet schrijven (zie het daemonlog), dus het wordt nog niet geserveerd. Voer `cipi-local install tool adminer` uit om het opnieuw te proberen.
daemon-adminer-domain-in-use = { $domain } wordt gebruikt door { $owner }, dus Adminer wordt daar niet geserveerd. Geef Adminer een ander domein met `cipi-local adminer domain <domein>`, of in de Adminer-rij in Tools van Cipi.
daemon-adminer-php-missing = Adminer draait op je standaard PHP-versie ({ $php }), die niet is geïnstalleerd. Installeer die met `cipi-local install php { $php }`.
daemon-adminer-invalid-database = ongeldige databasenaam { $name }: { $detail }
daemon-adminer-unreachable = De webproxy van Cipi draait niet of .{ $tld }-namen worden niet omgezet, dus Adminer kan niet worden geopend. Voer `cipi-local doctor` uit om te zien waarom.
daemon-web-tool-invalid-domain = { $domain } kan niet worden gebruikt als domein voor een webtool: { $detail }
daemon-web-tool-wildcard-domain = het domein van een webtool kan geen wildcard zijn
daemon-web-tool-domain-claimed = { $domain } wordt al gebruikt door { $owner }. Kies een domein dat geen site of proxy gebruikt.
