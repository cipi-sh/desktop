<?php

return [
    'path' => '/docs/updates/',
    'title' => 'Updates',
    'description' => 'How Cipi Desktop updates itself, PHP, Node and the databases: it tells you, you decide when, and the files are signed. Stable and edge channels.',
    'lead' => 'It tells you there is something new. When to install it is up to you, never in the middle of a demo.',
    'og' => ['title' => 'It tells you. {You decide.}', 'kicker' => 'Docs · Under the hood'],
    'body' => function () { ?>
<h2 id="cipi">Cipi itself</h2>
<p>The app shows what is new and asks. On Linux it installs the package of your distribution, so it asks for your password. In a terminal:</p>
<?= code("cipi-local update            # is there a new one?\ncipi-local update --yes      # install it") ?>
<p>The sites stop for the moment in which the service restarts. Your projects, databases and settings stay as they are.</p>

<h2 id="tools">PHP, Node and the tools</h2>
<p>Cipi looks for newer builds twice a day, and marks those that have one.</p>
<?= code("cipi-local update php 8.4             # or all of them, without a number\ncipi-local install tool composer      # again: it brings the newest") ?>
<p>You asked for PHP <code>8.4</code>, and you stay on 8.4: only its last number changes. A Composer you chose by number stays there too, until you ask for the newest.</p>

<h2 id="services">Databases</h2>
<p>A service stays on its version until you change it. Take a <a href="/docs/services/#databases">copy</a> first, then:</p>
<?= code("cipi-local service available mysql\ncipi-local service change-version mysql 8.4") ?>

<h2 id="channels">Stable, or edge</h2>
<p><strong>Stable</strong> is what you get. <strong>Edge</strong> brings the versions we are about to release, for who likes to find the problems first: <strong>Settings</strong>, or <code>cipi-local update --edge --yes</code>. <code>--stable</code> goes back, from the next stable version on.</p>

<h2 id="cipi-2">From Cipi 2</h2>
<p>Cipi for Mac 2 was an app for servers, with a smaller local environment. Version 3 keeps your servers, and offers to bring the sites over; local databases have to be exported first. The <a href="<?= REPO ?>/blob/main/docs/guide/upgrading-from-cipi-2.md">guide to the upgrade</a> says how.</p>
<p>What changes in each version is in the <a href="<?= REPO ?>/blob/main/CHANGELOG.md">changelog</a>.</p>
<?php },
];
