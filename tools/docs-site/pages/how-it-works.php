<?php

return [
    'path' => '/docs/how-it-works/',
    'title' => 'How it works',
    'description' => 'What runs when Cipi Desktop is on: a service in Rust that is your web server, your .test names and your certificates, PHP-FPM per version, and no root.',
    'lead' => 'One service, written in Rust, that runs as you. It is the web server, the name server and the certificate authority of your sites.',
    'og' => ['title' => 'One service. {Not root.}', 'kicker' => 'Docs · Under the hood'],
    'body' => function () { ?>
<h2 id="request">What happens when you open shop.test</h2>
<ol>
  <li>The browser asks who <code>shop.test</code> is. The system passes the question to Cipi, which answers <code>127.0.0.1</code>.</li>
  <li>It connects to port 443. Cipi has a certificate for that name, or makes one there and then.</li>
  <li>Cipi knows which folder the name belongs to. An image or a stylesheet it sends itself.</li>
  <li>For the rest, it hands the request to the PHP of that site, and gives you the answer.</li>
</ol>
<p>There is no nginx, no Apache and no dnsmasq in the way, so there is no file of theirs to edit either.</p>

<h2 id="pieces">The pieces</h2>
<?= table(['', 'What it is'], [
    ['<code>cipid</code>', 'The service: web server, <code>.test</code> names, certificates, mail, and the one that starts PHP and the databases'],
    ['<code>cipi-local</code>', 'The command. It asks the service, over a socket that only you can open'],
    ['The app', 'The same, with a window. Close it, and your sites stay up'],
    ['<code>cipi-helper</code>', 'The only part that ever runs as root: it does one thing, when you type your password, and it ends'],
]) ?>
<p>PHP is PHP-FPM, a group of workers for each version. A crash in one version does not reach the sites of another.</p>

<h2 id="privileges">What needs your password</h2>
<?= table(['', 'macOS', 'Linux'], [
    ['<strong>Trust</strong> the certificates', 'The keychain', 'The store of the system'],
    ['Send <strong>.test</strong> to Cipi', 'A file in <code>/etc/resolver</code>', 'systemd-resolved, or NetworkManager'],
    ['Answer on <strong>80 and 443</strong>', 'Two small forwarders of launchd', 'A capability on <code>cipid</code>'],
]) ?>
<?= code("sudo cipi-local elevate       # all three\nsudo cipi-local unelevate     # and back") ?>

<h2 id="no-root">Without administrator rights</h2>
<p>A company laptop may never give you that password. Everything still works on port 8080:</p>
<ul>
  <li><code>http://localhost:8080/~shop.test</code> opens a site;</li>
  <li><code>http://localhost:8080/</code> lists them all.</li>
</ul>
<p>One site at a time in each browser, and without HTTPS.</p>

<h2 id="files">Where things are</h2>
<?= table(['', 'macOS', 'Linux'], [
    ['Settings', '<code>~/Library/Application Support/sh.cipi.Cipi/cipi.toml</code>', '<code>~/.config/cipi/cipi.toml</code>'],
    ['PHP, services and their data, certificates', '<code>~/Library/Application Support/sh.cipi.Cipi</code>', '<code>~/.local/share/cipi</code>'],
]) ?>
<p>On Linux the service is a systemd one, of your user: <code>systemctl --user status cipi</code>.</p>

<h2 id="source">The source</h2>
<p>Everything is in <a href="<?= REPO ?>">one repository</a>, under the MIT licence: the service and the command in Rust, the app in Tauri and Vue. The local environment is based on <a href="https://github.com/forjedio/yerd">Yerd</a> by Forjed, who also build the PHP and the databases it downloads.</p>
<?= guide('guide/daemon.md', 'The service, in depth:') ?>
<?php },
];
