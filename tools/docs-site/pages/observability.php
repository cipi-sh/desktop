<?php

return [
    'path' => '/docs/observability/',
    'title' => 'Observability',
    'description' => 'See how every local site is doing: requests, slow pages, exceptions, logs, queues and schedule of Laravel, Symfony, WordPress and any other project, with nothing to install in them.',
    'lead' => 'What went wrong today, in which site, and on which line. One page for all your sites, whatever they are made with, and nothing to add to any of them.',
    'og' => ['title' => 'Every site, {at a glance}', 'kicker' => 'Docs · See what happens'],
    'body' => function () { ?>
<?= film('watch') ?>
<p>If you know Laravel Pulse and Telescope, this is the same idea without the package: it also works for Symfony, WordPress, and a project that is not in PHP. Choose a site or all of them, and the last 5 minutes, hour or day.</p>
<?= table(['', 'What it has'], [
    ['<strong>Now</strong>', 'Who takes the processor and the memory, the sites one by one, the slow pages, the queries that cost the most'],
    ['<strong>Requests</strong>', 'Each request and where its time went. It is <a href="/docs/insights/">Insights</a>'],
    ['<strong>Exceptions</strong>', 'Each different error once, with how many times, its steps, and your line of code'],
    ['<strong>Logs</strong>', 'The logs of every site and of PHP, in one place, as they are written'],
    ['<strong>Queues</strong>', 'What waits and what failed, in Laravel, Symfony Messenger and Action Scheduler. Try again, or delete'],
    ['<strong>Schedule</strong>', 'What each site does by itself, and when it is due'],
]) ?>

<h2 id="cost">Does it slow the sites down?</h2>
<p>By less than a millisecond for each request, measured on a Laravel application. So it is on for every site from the start. What is recorded stays on your computer for a day, and never takes more than 2 GB. You turn it off for one site, or for all.</p>

<h2 id="fix">From the error to the line</h2>
<p>A click opens the file at its line in the <a href="/docs/code/">editor of the site</a>, or in yours. Or hand the error to the <a href="/docs/assistant/">assistant</a>, with its steps and what the log says around it.</p>
<?= guide('guide/observability.md', 'The whole guide:') ?>
<?php },
];
