<?php

return [
    'path' => '/docs/proxies/',
    'title' => 'Proxies',
    'description' => 'Give a .test name and trusted HTTPS to anything on a port of your computer, a Node server, a container, Reverb, or answer a path of a site with it.',
    'lead' => 'The Node application, the container, the admin panel on port 9001: whatever listens on a port can have a name and a padlock too.',
    'og' => ['title' => 'localhost:3000, {with a name}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<?= shot('proxies', 'The Proxies page: names and paths that lead to a port of this computer') ?>
<h2 id="name">A name for a port</h2>
<?= code("cipi-local proxy add docs http://localhost:3000\ncipi-local secure docs            # https://docs.test") ?>
<p>The name can have dots, <code>api.account</code>, and take more <a href="/docs/sites/#domains">domains</a> and <a href="/docs/sites/#headers">headers</a> like a site.</p>

<h2 id="path">A path of a site</h2>
<p>Everything on <code>shop.test</code> goes to PHP, except what is below <code>/app</code>:</p>
<?= code('cipi-local proxy add shop /app http://127.0.0.1:8080') ?>
<p>This is what a WebSocket server wants: same address, same certificate, so cookies work and there is no cross-origin setting to write. For Laravel Reverb you do not even need this: add it from <a href="/docs/services/#reverb">Services</a> and the rule comes with it.</p>

<h2 id="know">Good to know</h2>
<ul>
  <li>WebSockets go through, and the server behind sees the original host and the address of the visitor in the usual <code>X-Forwarded-*</code> headers.</li>
  <li>If nothing answers on the port you get a <code>502</code> at once, not a page that hangs.</li>
  <li>Without administrator rights Cipi itself uses 8080 and 8443: move the server that wants one of the two.</li>
  <li>A service that Cipi starts for you is a <a href="/docs/processes/">process</a>; a service that something else starts is a proxy. Often you want both.</li>
</ul>
<?= guide('guide/proxies.md', 'The whole guide:') ?>
<?php },
];
