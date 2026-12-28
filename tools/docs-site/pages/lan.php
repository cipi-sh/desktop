<?php

return [
    'path' => '/docs/lan/',
    'title' => 'On your phone',
    'description' => 'Open a local .test site on a phone or another computer of the same network: scan a code, or set the device up to use the .test names and the certificate.',
    'lead' => 'A narrow browser window is not a phone. Scan a code and hold the real thing.',
    'og' => ['title' => 'Scan it. {Hold it.}', 'kicker' => 'Docs · Show it'],
    'body' => function () { ?>
<?= term([
    ['c' => 'cipi-local lan enable'],
    ['c' => 'cipi-local lan open shop'],
    ['o' => 'shop is open on the LAN at http://192.168.1.42:7400', 'd' => 500],
    ['o' => 'Scan this on a phone on the same network:', 'd' => 200],
], ['title' => 'The phone beside you']) ?>
<?= shot('lan', 'The LAN page: the switch, the address of this computer, and a code to scan for each open site') ?>
<p>Only the sites you open are reachable this way, and only from your own network. Each one keeps its port, so a bookmark on the phone still works tomorrow.</p>
<p>It is plain <code>http://</code>, on the address of your computer. If the application writes <code>shop.test</code> in its links, set <code>APP_URL</code> to that address while you test, and build the frontend: the Vite server does not leave your computer.</p>

<h2 id="setup">Another computer, with the real names</h2>
<p>A second Mac or a Linux computer can use <code>https://shop.test</code> as you do. <strong>Create setup code</strong>, or <code>cipi-local remote-setup</code>, prints a command to run there. It trusts your certificates and sends <code>.test</code> to you; the code works once, for 15 minutes.</p>
<p>For this, your computer has to answer on ports 80 and 443 from outside too. On a Mac:</p>
<?= code('sudo cipi-local elevate lan') ?>

<h2 id="off">When you are done</h2>
<?= code('cipi-local lan disable') ?>
<?= callout('<p>This is off until you turn it on. Do not leave it on in a café: databases and mail are never exposed, your sites are. This part is recent, and still marked as beta.</p>', 'warn') ?>
<?= guide('cli/lan.md', 'Firewall, ports, other systems:') ?>
<?php },
];
