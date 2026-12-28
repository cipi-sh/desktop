<?php

return [
    'path' => '/docs/headless/',
    'title' => 'Without the app',
    'description' => 'Install only the service and the cipi-local command on a computer without a desktop: a virtual machine, a Mac mini in a cupboard, a shared test box.',
    'lead' => 'A virtual machine, a Mac mini in a cupboard, a box the team tests on: the same environment, all in the terminal.',
    'og' => ['title' => 'No window {needed}', 'kicker' => 'Docs · Terminal and agents'],
    'body' => function () { ?>
<h2 id="install">Install</h2>
<p>As yourself, not as root:</p>
<?= install() ?>
<p>It goes in <code>~/.cipi/bin</code>, and the download is checked against the sums of the release. It needs Linux with systemd and glibc 2.34 or newer, x86-64 or arm64, or a Mac with Apple silicon.</p>

<h2 id="service">Start it with the computer</h2>
<?= code('cipi-local daemon install', 'bash', 'Linux') ?>
<?= code('sudo ~/.cipi/bin/cipi-local daemon install', 'bash', 'macOS') ?>
<p>From then on it is there after every start, also if nobody signs in. It still runs as you.</p>
<?= term([
    ['c' => 'cipi-local install php 8.4'],
    ['c' => 'cipi-local park ~/sites'],
    ['c' => 'cipi-local service install mariadb'],
    ['c' => 'cipi-local sites'],
    ['o' => 'NAME   KIND     PHP             SECURE   SERVED   DOCROOT', 'd' => 400],
    ['o' => 'blog   parked   8.4 (default)   false    public   /home/dev/sites/blog'],
], ['title' => 'A box to test on']) ?>

<h2 id="sudo">Names, ports, certificates</h2>
<p><code>sudo</code> does not look in your folders, so write the whole path:</p>
<?= code('sudo ~/.cipi/bin/cipi-local elevate') ?>
<p>Or do without: <code>http://localhost:8080/~blog.test</code> needs no rights at all, and in a test you can say which site you want in a header.</p>
<?= code('curl -H "X-Cipi-Site: blog.test" http://localhost:8080/') ?>

<h2 id="update">Update, and the log</h2>
<?= code("cipi-local update --yes\njournalctl --user -u cipi -f        # Linux") ?>
<?= callout('<p>This is a place to develop and to test, <strong>not a web server for the public</strong>: its databases have no password. For production there is <a href="https://cipi.sh/">Cipi</a>.</p>', 'warn') ?>
<p>One or the other: the script stops if the app is already installed on that computer.</p>
<?= guide('guide/headless.md', 'Options, updates, removal:') ?>
<?php },
];
