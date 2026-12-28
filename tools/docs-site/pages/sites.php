<?php

return [
    'path' => '/docs/sites/',
    'title' => 'Sites',
    'description' => 'How a folder becomes a site on .test in Cipi Desktop: parked folders, linked projects, web roots, more domains, wildcards, headers and routing rules.',
    'lead' => 'A site is a folder with an address. You choose whether Cipi watches a whole folder of projects or one project at a time; it works out the rest.',
    'og' => ['title' => 'A folder {with an address}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<h2 id="park">Park a folder, or link a project</h2>
<p><strong>Parking</strong> a folder makes a site of everything inside it, now and later:</p>
<?= tree(<<<'TXT'
~/Sites/blog              <span class="c">→  http://blog.test</span>
~/Sites/shop              <span class="c">→  http://shop.test</span>
~/Sites/laravel.com       <span class="c">→  http://laravel.test</span>
TXT, 'cipi-local park ~/Sites') ?>
<p>A folder named after a domain loses the <code>.com</code>. You can park more than one folder; <code>cipi-local unpark</code> stops serving one, and deletes nothing.</p>
<p><strong>Linking</strong> gives an address to one project, wherever it is, with a name you choose:</p>
<?= code("cd ~/Code/invoices-2024\ncipi-local link invoices      # http://invoices.test") ?>
<p>A name has letters, digits and hyphens. In the app both are under <strong>Add existing</strong>.</p>

<h2 id="site">Everything about a site</h2>
<?= shot('site', 'The details of a site: open it in the browser, the editor or a terminal; its PHP, Node, HTTPS, framework, packages and domains') ?>
<p>Click a site for its details: open it in the browser, in your editor, in a terminal or in the file manager; change its PHP, its Node, its HTTPS. Stars and groups keep a long list in order. The <strong>⋯</strong> menu has the rest, from the web root to the public link.</p>

<h2 id="root">The web root</h2>
<p>Most frameworks do not serve their root folder. Cipi looks at the project and picks the right one:</p>
<?= table(['Framework', 'Served from'], [
    ['Laravel, Symfony, CodeIgniter 4', '<code>public/</code>'],
    ['CakePHP', '<code>webroot/</code>'],
    ['Drupal with Composer, Yii2', '<code>web/</code>'],
    ['Magento 2', '<code>pub/</code>'],
    ['WordPress, plain PHP', 'the project itself'],
]) ?>
<p>It keeps looking: clone a project into a parked folder and it is served correctly a second later. To decide yourself, <strong>⋯</strong> › <strong>Change web root…</strong>, or <code>cipi-local root shop web</code>; <code>--auto</code> gives it back to Cipi.</p>

<h2 id="domains">More domains</h2>
<p>A site answers at its own name and nothing else, until you add to it: another name, a subdomain, a wildcard for an application with a tenant per subdomain.</p>
<?= term([
    ['c' => 'cipi-local domain add invoices api.invoices.test'],
    ['o' => [['ok', 'ok']], 'd' => 250],
    ['c' => "cipi-local domain add invoices '*.invoices.test'"],
    ['o' => [['ok', 'ok']], 'd' => 250],
    ['c' => 'cipi-local domain list invoices'],
    ['o' => 'invoices: invoices.test (primary), api.invoices.test, *.invoices.test', 'd' => 300],
], ['title' => 'Domains']) ?>
<p>An exact name wins over a wildcard, so <code>admin.invoices.test</code> can belong to another site.</p>

<h2 id="headers">Headers and routes</h2>
<p>A frontend on <code>app.test</code> that calls <code>api.test</code> needs one header, and there is no nginx file to look for:</p>
<?= code('cipi-local header set api Access-Control-Allow-Origin https://app.test') ?>
<p>A <strong>routing rule</strong> says who answers below a path when no file does: an old portal with its API in a folder, or a frontend that has its own router.</p>
<?= code("cipi-local route add portal /api api/index.php\ncipi-local route add dashboard / index.html") ?>

<h2 id="wordpress">WordPress, already signed in</h2>
<p>On a WordPress site, <strong>WP Admin</strong> opens the dashboard as its administrator, without the sign-in page. It is on for the sites that Cipi creates; for the others, turn on <strong>WordPress auto-login</strong> in the details.</p>
<?= guide('guide/sites.md', 'Every setting of a site:') ?>
<?php },
];
