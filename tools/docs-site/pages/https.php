<?php

return [
    'path' => '/docs/https/',
    'title' => 'HTTPS',
    'description' => 'Trusted HTTPS for every .test site in Cipi Desktop: a certificate authority made on your computer, a certificate per site, no mkcert and no warnings.',
    'lead' => 'Cookies, passkeys, service workers and half of the APIs you call want HTTPS. Here it is a switch, and the browser trusts it.',
    'og' => ['title' => 'A padlock {on .test}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<h2 id="on">Turn it on</h2>
<?= term([
    ['c' => 'cipi-local secure shop'],
    ['o' => [['ok', 'ok']], 'd' => 300],
    ['o' => [['# https://shop.test: the padlock is there, http:// redirects', 'dim']], 'd' => 500],
], ['title' => 'HTTPS']) ?>
<p>Or the <strong>HTTPS</strong> switch in the details of a site. <code>cipi-local unsecure shop</code> turns it off.</p>
<p>For Laravel, remember <code>APP_URL=https://shop.test</code>. On a WordPress or a CodeIgniter site, Cipi changes the address the application has stored.</p>

<h2 id="trust">Why the browser trusts it</h2>
<p>On its first start Cipi makes a <strong>certificate authority</strong> for this computer, and the setup asks your password to add it to those the system trusts. From then on each site gets a certificate of its own, signed by it, the first time somebody opens it.</p>
<ul>
  <li>The key of the authority never leaves your computer, and only your account can read it.</li>
  <li>It can sign certificates for sites, and no other authorities.</li>
  <li>Wildcards such as <code>*.shop.test</code> are covered when you <a href="/docs/sites/#domains">add them to the site</a>.</li>
</ul>
<p>Skipped it in the setup?</p>
<?= code('sudo cipi-local elevate trust') ?>

<h2 id="browsers">Firefox, and the browsers of Linux</h2>
<p>They keep a list of their own, and Cipi adds itself to it. It needs <code>certutil</code>, which many distributions leave out. If the browser still complains, install it and trust again:</p>
<?= code('sudo apt install libnss3-tools', 'bash', 'Ubuntu, Debian') ?>
<?= code('sudo dnf install nss-tools', 'bash', 'Fedora') ?>
<p>A browser you have never opened has no list yet: open it once first.</p>

<h2 id="php">When PHP calls another site</h2>
<p>An application that calls <code>https://api.test</code> with cURL finds the certificate good too, because Cipi’s PHP knows the authority. Node does not look there; if it complains, <code>cipi-local status</code> prints the path of the certificate, for <code>NODE_EXTRA_CA_CERTS</code>.</p>

<h2 id="test">Why .test</h2>
<p>The name is reserved: it can never exist on the internet, so sending it to your computer hides nobody’s site. You can choose another ending, <code>cipi-local tld --help</code> says how.</p>
<?= guide('guide/https.md', 'Certificates, in depth:') ?>
<?php },
];
