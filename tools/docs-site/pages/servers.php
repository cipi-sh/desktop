<?php

return [
    'path' => '/docs/servers/',
    'title' => 'Servers, if you have them',
    'nav' => 'Cipi servers',
    'description' => 'Cipi Desktop also runs servers with Cipi: applications, deploys, databases and certificates, from the window where you develop. Optional, and off until you connect one.',
    'lead' => 'Everything in these docs works without a server. If yours run <a href="https://cipi.sh/">Cipi</a>, the same window looks after them.',
    'og' => ['title' => 'From .test {to production}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('server', 'A server with Cipi in the app: its applications, its health, and what needs attention') ?>
<h2 id="what">What it adds</h2>
<p>Applications, deploys and rollbacks, databases, certificates, backups, logs, firewall: what the server’s own panel does, without a panel to host. The app talks to the server’s API over HTTPS, with a token kept in the keychain of your system. Nothing sits in between.</p>
<p>And it closes the circle with your projects: the page of a local site lists the applications that run it, says if they are behind, and shows the commits a deploy would bring.</p>
<h2 id="connect">Connect one</h2>
<p>On the server, make a token:</p>
<?= code("sudo cipi api token create --name=desktop --full-access", 'bash', 'On the server') ?>
<p>In the app, <strong>Servers</strong> › <strong>Connect a server</strong>: its address, and the token. Or let the server write it all in a <a href="/docs/cipi-links/">Cipi link</a>, with its SSH and its databases.</p>
<h2 id="cipi">What Cipi is</h2>
<p>An open-source platform that turns a VPS into a place to deploy PHP: isolated applications, releases without downtime, queues, certificates. It has <a href="https://cipi.sh/docs">docs of its own</a>, with a <a href="https://cipi.sh/docs/desktop-overview">section on this app and servers</a>.</p>
<?= guide('guide/servers.md', 'The whole guide:') ?>
<?php },
];
