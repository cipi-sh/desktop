<?php

return [
    'path' => '/docs/php/',
    'title' => 'PHP versions',
    'nav' => 'PHP',
    'description' => 'PHP 8.2 to 8.5 side by side in Cipi Desktop, 7.4 to 8.1 on request, one version per site, settings per version, custom extensions and the terminal.',
    'lead' => 'The new project wants 8.5, the one from 2019 stops at 7.4. Install both, and let each site have its own.',
    'og' => ['title' => 'One PHP {for each site}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<?= shot('php', 'PHP 8.4 in Cipi: its settings, its extra extensions, and the Xdebug switch') ?>
<h2 id="install">Install a version</h2>
<?= term([
    ['c' => 'cipi-local install php 8.4'],
    ['bar' => 'PHP 8.4', 'ms' => 1400],
    ['o' => [['ok', 'ok']]],
    ['c' => 'cipi-local use shop 8.4'],
    ['o' => [['ok', 'ok']], 'd' => 300],
], ['title' => 'PHP']) ?>
<p>Or <strong>PHP</strong> › <strong>Install PHP</strong>. The builds are self-contained: no Homebrew, no package of your distribution, nothing compiled here. They are signed, and checked before they run.</p>
<p>You ask for <code>8.4</code> and get its newest patch. When a newer one comes out, Cipi tells you; <code>cipi-local update php 8.4</code> installs it.</p>

<h2 id="site">One per site</h2>
<p>A site follows the <strong>default</strong> version until you choose another one in its details, or with <code>cipi-local use shop 8.3</code>. <code>cipi-local use 8.5</code>, without a site, changes the default.</p>

<h2 id="terminal">In the terminal</h2>
<p><code>php</code> and <code>composer</code> are the default version. Inside a project that uses another one, <code>exec</code> runs the right one:</p>
<?= code("cd ~/Sites/shop\ncipi-local exec php artisan migrate\ncipi-local exec composer install\ncipi-local which php") ?>

<h2 id="settings">Settings</h2>
<p><strong>Shared defaults</strong> hold for every version: memory, upload size, execution time. A version can have its own on top. No <code>php.ini</code> to look for:</p>
<?= code("cipi-local php ini set 8.4 apc.shm_size 128M") ?>
<p>Only the version you change restarts, so the other sites do not notice.</p>

<h2 id="extensions">Extensions</h2>
<p>What Laravel, Symfony and WordPress ask for is already in: <code>intl</code>, <code>gd</code>, <code>imagick</code>, <code>redis</code>, <code>sodium</code>, <code>opcache</code>, <code>swoole</code>, the drivers of MySQL, PostgreSQL and SQLite. <code>php -m</code> has the list. One of yours goes in as a file:</p>
<?= code('cipi-local php ext add 8.4 ~/lib/scrypt.so') ?>

<h2 id="legacy">PHP 7.4, 8.0 and 8.1</h2>
<p>They no longer get security fixes, so Cipi installs them only if you say you know:</p>
<?= code('cipi-local install php 7.4 --legacy') ?>
<p>A site can use them; they cannot be the default. <a href="/docs/insights/">Insights</a> times their requests without seeing the queries, and there is no Xdebug or coverage for them.</p>
<?= guide('guide/php-versions.md', 'All the settings and the list of extensions:') ?>
<?php },
];
