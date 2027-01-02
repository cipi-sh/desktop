<?php

return [
    'path' => '/docs/php/',
    'title' => 'PHP versions',
    'nav' => 'PHP',
    'description' => 'PHP 8.2 to 8.6 side by side in Cipi Desktop, 7.4 to 8.1 on request, one version per site, settings per version, custom extensions and the terminal.',
    'lead' => 'The new project wants 8.6, the one from 2019 stops at 7.4. Install both, and let each site have its own.',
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
<p>Or <strong>PHP</strong> › <strong>Install PHP</strong>. The builds are self-contained: no Homebrew, no package of your distribution, nothing compiled here. They are made from the source of php.net with <a href="https://github.com/crazywhalecc/static-php-cli">StaticPHP</a>, signed by <a href="https://github.com/forjedio/yerd-php">Forjed</a>, who publishes them, and checked before they are installed.</p>
<p>You ask for <code>8.4</code> and get its newest patch. When a newer one comes out, Cipi tells you; <code>cipi-local update php 8.4</code> installs it.</p>

<h2 id="versions">Which versions there are</h2>
<?= table(['PHP', 'What works'], [
    ['<strong>8.6</strong>', 'Sites, the terminal, Composer, Laravel. Xdebug, code coverage and the queries of <a href="/docs/insights/">Insights</a> are not out for it yet: Cipi gets them when they are'],
    ['<strong>8.2&nbsp;to&nbsp;8.5</strong>', 'Everything'],
    ['<strong>7.4&nbsp;to&nbsp;8.1</strong>', 'Sites and the terminal, for old projects, <a href="#legacy">when you ask for them</a>'],
]) ?>
<p><code>cipi-local list php --available</code> has the list of the moment. On a new computer, the setup installs the newest one that has everything.</p>

<h2 id="site">One per site</h2>
<p>A site follows the <strong>default</strong> version until you choose another one in its details, or with <code>cipi-local use shop 8.3</code>. <code>cipi-local use 8.5</code>, without a site, changes the default.</p>

<h2 id="terminal">In the terminal</h2>
<p><code>php</code> and <code>composer</code> follow the folder you are in, and so do <code>laravel</code> and <code>wp</code>. The first of these that applies wins:</p>
<?= table(['Which PHP', 'Set it with'], [
    ['1. The one of <strong>this terminal</strong>, until you close it', '<code>cipi-local use 8.4 --terminal</code>'],
    ['2. The one of <strong>the site</strong> the folder belongs to', '<code>cipi-local use . 8.3</code>'],
    ['3. The <strong>default</strong>', '<code>cipi-local use 8.5</code>'],
]) ?>
<?= code("cd ~/Sites/shop\ncipi-local use                          # which one runs here, and why\nphp artisan migrate                     # on the PHP of the site\ncipi-local use 8.4 --terminal           # only here, to try\ncipi-local use --default --terminal     # back to the site's") ?>
<?= shot('php-terminal', 'In your terminal: the php that runs there is Cipi’s, the three ways to choose its version, and Composer with its updates') ?>
<h3 id="first">Another <code>php</code> answers</h3>
<p>Herd’s or Homebrew’s comes first on your <code>PATH</code>. <strong>PHP</strong> › <strong>In your terminal</strong> says so, and <strong>Use Cipi’s</strong> puts it right from the next terminal. The same, typed:</p>
<?= code('cipi-local path install --first') ?>

<h2 id="settings">Settings</h2>
<p><strong>Shared defaults</strong> hold for every version: memory, upload size, execution time. A version can have its own on top. No <code>php.ini</code> to look for:</p>
<?= code("cipi-local php ini set 8.4 apc.shm_size 128M") ?>
<p>Only the version you change restarts, so the other sites do not notice.</p>

<h2 id="extensions">Extensions</h2>
<p>What Laravel, Symfony and WordPress ask for is already in: <code>intl</code>, <code>gd</code>, <code>imagick</code>, <code>redis</code>, <code>sodium</code>, <code>opcache</code>, <code>swoole</code> (not on 8.6 yet), the drivers of MySQL, PostgreSQL, SQLite and MongoDB. <code>php -m</code> has the list. One of yours goes in as a file:</p>
<?= code('cipi-local php ext add 8.4 ~/lib/scrypt.so') ?>

<h2 id="legacy">PHP 7.4, 8.0 and 8.1</h2>
<p>They no longer get security fixes, so Cipi installs them only if you say you know:</p>
<?= code('cipi-local install php 7.4 --legacy') ?>
<p>A site can use them; they cannot be the default. <a href="/docs/insights/">Insights</a> times their requests without seeing the queries, and there is no Xdebug or coverage for them.</p>
<?= guide('guide/php-versions.md', 'All the settings and the list of extensions:') ?>
<?php },
];
