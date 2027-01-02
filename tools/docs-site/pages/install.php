<?php

return [
    'path' => '/docs/install/',
    'title' => 'Install',
    'description' => 'Install Cipi Desktop on macOS (Apple silicon) or Linux: the .dmg, the .deb, the .rpm, the Arch package, or the service without the app. And how to take it away.',
    'lead' => 'One file to download, one password to type. It takes a few minutes, most of them for PHP to arrive.',
    'og' => ['title' => 'Install {on macOS and Linux}', 'kicker' => 'Docs · Start'],
    'body' => function () { ?>
<h2 id="needs">What you need</h2>
<?= table(['', 'Runs on'], [
    ['<strong>macOS</strong>', '13 or later, on Apple silicon. There is no build for Intel Macs.'],
    ['<strong>Linux</strong>', 'x86-64 or arm64: Ubuntu 22.04, Debian 12, Fedora 42, Arch, or newer (glibc 2.35)'],
    ['<strong>Windows</strong>', 'Not supported. <a href="/docs/compare/#windows">Other tools are</a>.'],
]) ?>

<h2 id="macos">macOS</h2>
<ol>
  <li>Download <code>Cipi_MacOS_AppleSilicon_v….dmg</code> from the <a href="<?= REPO ?>/releases/latest">latest release</a>.</li>
  <li>Open it and drag <strong>Cipi</strong> to Applications.</li>
  <li>Open Cipi. macOS may ask you to allow its service in System Settings › General › Login Items.</li>
</ol>

<h2 id="linux">Linux</h2>
<p>Download the package of your distribution from the <a href="<?= REPO ?>/releases/latest">latest release</a> and install it with your package manager, so that it brings what it needs.</p>
<?= code('sudo apt install ./Cipi_Linux_x86_64_v*.deb', 'bash', 'Ubuntu, Debian') ?>
<?= code('sudo dnf install ./Cipi_Linux_x86_64_v*.rpm', 'bash', 'Fedora') ?>
<?= code('sudo pacman -U ./Cipi_Linux_x86_64_v*.pkg.tar.zst', 'bash', 'Arch') ?>
<p>On an arm64 computer the files are called <code>Arm64</code> in place of <code>x86_64</code>, for Debian, Ubuntu and Fedora.</p>

<h2 id="first-time">The first time</h2>
<p>Cipi asks what you came for. For a local environment choose <strong>Set up this computer</strong>; the other two, a Cipi server and your passwords, stay one click away.</p>
<?= shot('welcome', 'The first screen: set up this computer, connect a Cipi server, or save your servers and passwords') ?>
<ol>
  <li><strong>Install.</strong> The service, the newest PHP and the terminal commands, with one click.</li>
  <li><strong>Projects.</strong> Choose the folder you keep them in. Nothing is moved or changed.</li>
  <li><strong>HTTPS and addresses.</strong> Your password, once, for three things: to trust the certificates of your sites, to send <code>.test</code> names to Cipi, and to answer on ports 80 and 443.</li>
</ol>
<?= callout('<p>No password to give? Skip the third step. Your sites still work, at <code>http://localhost:8080/~shop.test</code>. <a href="/docs/how-it-works/#no-root">Without administrator rights</a> says how.</p>', 'tip') ?>
<p>Coming from Herd, Valet or another tool that is still running? They want the same ports. Read <a href="/docs/coming-from/">Coming from another tool</a> first.</p>

<h2 id="terminal">In the terminal</h2>
<p>The setup puts <code>cipi-local</code> on your <code>PATH</code>, with <code>php</code>, <code>composer</code> and the other tools you install. Open a new terminal, and look:</p>
<?= term([
    ['c' => 'cipi-local status'],
    ['o' => 'daemon    running (pid 4821, up 2h 13m, rss 6.2 MB)', 'd' => 400],
    ['o' => 'tld       .test'],
    ['o' => 'http      80'],
    ['o' => 'https     443'],
    ['o' => 'dns       127.0.0.1:1053'],
    ['o' => 'sites     3 parked, 1 linked, 2 secured'],
    ['o' => 'php'],
    ['o' => '  8.5 (default)  running  pid 4830'],
], ['title' => 'Is it there?']) ?>
<p>For a computer without a screen there is the <a href="/docs/headless/">service without the app</a>:</p>
<?= install() ?>

<h2 id="uninstall">Take it away</h2>
<?= code('sudo cipi-local uninstall') ?>
<p>It stops the service, takes back the certificate, the <code>.test</code> names and the ports, and asks before it deletes its settings, its PHP versions and its databases. Then move the app to the Trash, or remove the package. <strong>Your projects are never touched.</strong></p>
<?= callout('<p>The databases of your projects live in Cipi’s services. <a href="/docs/services/#databases">Back them up</a> before you go.</p>', 'warn') ?>
<?= guide('guide/getting-started.md', 'The whole guide:') ?>
<?php },
];
