<?php

return [
    'path' => '/docs/suite/',
    'title' => 'Packages for your sites',
    'nav' => 'Suite',
    'description' => 'Add Larapilot, Partitura, Checkpoint and the other packages of the family to a local site from Cipi Desktop: Composer on the right PHP, then their setup.',
    'lead' => 'The packages of the same family, added to a site with a click: Composer on the PHP of that site, then the setup of the package.',
    'og' => ['title' => 'One click, {and set up}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('suite', 'The Suite page: each package, the sites that have it, and a button to add it to another') ?>
<?= table(['Package', 'For', 'What it does'], [
    ['<a href="https://larapilot.web.ap.it/">Larapilot</a>', 'Laravel', 'Specs, backlog and quality checks for the agents that write the application'],
    ['<a href="https://partitura.web.ap.it/">Partitura</a>', 'Symfony', 'The same, for Symfony'],
    ['<a href="https://checkpoint.web.ap.it/">Checkpoint</a>', 'Laravel', 'A security scan of code, settings and packages'],
    ['<a href="https://github.com/andreapollastri/boogle-client">Boogle Client</a>', 'Laravel', 'Sends the errors of the application to your Boogle'],
    ['<a href="https://github.com/andreapollastri/checkin-client">Checkin Client</a>', 'Laravel', 'Sign in with your Checkin'],
    ['<a href="https://cipi.sh/docs/agent-install">Cipi Agent</a>, <a href="https://cipi.sh/docs/page-cache">Cipi Cache</a>, <a href="https://cipi.sh/docs/php-sdk">Cipi SDK</a>', 'PHP, Laravel, WordPress', 'For applications on a server with Cipi'],
]) ?>
<h2 id="terminal">In the terminal</h2>
<?= code("cd ~/Sites/blog\ncipi-local packages install larapilot\ncipi-local packages run larapilot doctor\ncipi-local packages list") ?>
<p>Any other package is Composer as always: <code>cipi-local exec composer require …</code> runs it on the PHP of the site. If a step fails or you cancel, look at <code>composer.json</code> in <a href="/docs/git/">Git</a> before going on.</p>
<h2 id="hosted">The ones that want a server</h2>
<p>Mario, Johnny, Hub, Boogle, Hackly, IndieStats, Newsletter, Checkin and Studio run on a server of yours. They are at the foot of this page.</p>
<?= guide('guide/suite.md', 'The whole guide:') ?>
<?php },
];
