<?php

return [
    'path' => '/docs/setup/',
    'title' => 'Set up a site with the wizard',
    'nav' => 'The wizard',
    'description' => 'The wizard of Cipi Desktop reads a Laravel or WordPress project and sets up what is missing: packages, .env, database, HTTPS, mail, queue, scheduled tasks and front end.',
    'lead' => 'A project that was just cloned is missing half of itself. Cipi looks at it, lists what it needs, and does it in one go.',
    'og' => ['title' => 'Cloned this morning. {Running now.}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<?= film('setup') ?>
<h2 id="start">Start it</h2>
<p>Open the site and choose <strong>Set up</strong>. Cipi has looked at its files, its settings and the services of this computer, and shows one line for each thing that is missing. What is right already is at the bottom, out of the way.</p>
<p>Untick what you do not want, then <strong>Set it up</strong>. You can leave the page: it goes on.</p>

<h2 id="what">What it does</h2>
<?= table(['In', 'It takes care of'], [
    ['<strong>Laravel</strong>', 'Composer packages, the <code>.env</code> and its key, HTTPS, the database with its tables and its example data, mail, Redis, the queue worker, the scheduled tasks, Reverb, the front end'],
    ['<strong>WordPress</strong>', 'HTTPS, the database, <code>wp-config.php</code>, the installation with the login you choose, the address left by a copy of the real site, mail, the scheduled tasks'],
    ['<strong>The others</strong>', 'Packages, database, HTTPS'],
]) ?>
<?= shot('setup-wordpress', 'The wizard on a WordPress site: what is missing, with a tick for each step') ?>
<p>Mail goes to <a href="/docs/mail/">the mail catcher</a>, so a test reaches no customer. The worker and the scheduled tasks become <a href="/docs/processes/">processes of the site</a>: all the time, or only while you use it.</p>

<h2 id="again">If something fails</h2>
<p>A step that fails says why, and stops only the steps that need it. Run it again as often as you like: what is done stays done. A database on another computer is never changed.</p>
<?= guide('guide/site-page.md', 'The whole guide:') ?>
<?php },
];
