<?php

return [
    'path' => '/docs/processes/',
    'title' => 'Vite, queues and the rest',
    'description' => 'Run Vite, Horizon, a queue worker or the scheduler with a site in Cipi Desktop: they start on the first request and stop when you leave the project alone.',
    'lead' => 'A project is rarely just PHP. Tell Cipi what else has to run, and stop keeping four terminals open for it.',
    'og' => ['title' => 'Four terminals {fewer}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<?= term([
    ['c' => 'cipi-local processes add acme-shop vite "npm run dev" --ready file:public/hot'],
    ['c' => 'cipi-local processes add acme-shop horizon "php artisan horizon"'],
    ['o' => [['# you open https://acme-shop.test …', 'dim']], 'd' => 900],
    ['c' => 'cipi-local processes list'],
    ['o' => 'acme-shop: ready, idle timeout 15 min (default), tunnel/LAN wake on (default)', 'd' => 400],
    ['o' => '  NAME     KIND    MODE        STATE    PID    COMMAND'],
    ['o' => ['  vite     daemon  on_request  ', ['running', 'ok'], '  48213  npm run dev']],
    ['o' => ['  horizon  daemon  on_request  ', ['running', 'ok'], '  48231  php artisan horizon']],
], ['title' => 'With the site']) ?>
<p>The first time you open the site, Cipi starts both, shows a waiting page while they get ready, then your page. Fifteen minutes after the last visit it stops them. A project you are not working on costs nothing.</p>

<h2 id="add">Add one</h2>
<p>In the details of a site, <strong>Processes</strong> › <strong>Add process</strong>. The common ones are ready to pick: Vite, Horizon, queue worker, scheduler, Reverb, migrations.</p>

<h2 id="when">When it runs</h2>
<?= table(['', 'Starts', 'Stops'], [
    ['<strong>On request</strong>', 'With the first visit', 'When the site has been quiet for 15 minutes'],
    ['<strong>Always</strong>', 'With Cipi', 'When you stop it'],
    ['<strong>Manual</strong>', 'When you say so', 'When you stop it'],
]) ?>
<p>A command that ends, such as <code>php artisan migrate --force</code>, is <strong>run once</strong>: it comes first, and the site waits for it to finish well.</p>

<h2 id="ready">When it is ready</h2>
<p>Cipi serves the page once the command says it is up: a file that appears (<code>file:public/hot</code>, the best one for Vite), a port that answers (<code>tcp:5173</code>), some seconds (<code>delay:5</code>), or simply that it is still running.</p>

<h2 id="wrong">When it goes wrong</h2>
<p>The site shows which command failed and the end of what it printed, with a button to try again: often it is an <code>npm install</code> you forgot. Who looks from outside, through a <a href="/docs/sharing/">link</a> or the network, sees only that the site is not available.</p>
<?= code("cipi-local processes logs acme-shop vite -n 50\ncipi-local processes restart acme-shop horizon    # after you changed a job") ?>

<h2 id="team">For the whole team</h2>
<p>Put them in the <a href="/docs/project-file/">project file</a>, and whoever clones the project has them too, after reading them and saying yes.</p>
<?= guide('guide/site-processes.md', 'Time limits, signals, logs:') ?>
<?php },
];
