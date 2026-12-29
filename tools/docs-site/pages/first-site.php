<?php

return [
    'path' => '/docs/first-site/',
    'title' => 'Your first site',
    'description' => 'From a folder of PHP projects to an address in the browser, with HTTPS, a database and the mail caught: in the app and in the terminal.',
    'lead' => 'You have a folder of projects, or an idea for a new one. Either way you are a minute from seeing it in the browser.',
    'og' => ['title' => 'From a folder {to shop.test}', 'kicker' => 'Docs · Start'],
    'body' => function () { ?>
<h2 id="folder">Projects you already have</h2>
<p>If you chose their folder in the setup, they are there already: open <strong>Sites</strong> and click one. To add another folder, <strong>Add existing</strong> on the same page.</p>
<?= term([
    ['c' => 'cipi-local park ~/Sites'],
    ['o' => [['ok', 'ok']], 'd' => 300],
    ['c' => 'cipi-local sites'],
    ['o' => 'NAME   KIND     PHP             SECURE   SERVED   DOCROOT', 'd' => 300],
    ['o' => 'blog   parked   8.4 (default)   false    /        /home/dev/Sites/blog'],
    ['o' => 'shop   parked   8.4 (default)   false    public   /home/dev/Sites/shop'],
], ['title' => 'A folder of projects']) ?>
<p>Each folder inside <code>~/Sites</code> is now a site. <code>~/Sites/shop</code> answers at <code>http://shop.test</code>, from its <code>public</code> directory, because Cipi saw that it is a Laravel application. Add a folder and its site appears; delete it and the site goes.</p>
<p>A project that lives elsewhere is <strong>linked</strong> on its own:</p>
<?= code("cd ~/Code/invoices\ncipi-local link", 'bash') ?>

<h2 id="new">A project that does not exist yet</h2>
<p><strong>New site</strong> creates it and serves it: Laravel, WordPress, Slim, CodeIgniter or CakePHP. It installs what is missing on the way, Composer and Node included. See <a href="/docs/new-project/">New project</a>.</p>
<?= clips(['new'], ['caption' => 'New site, from the button to the last field.']) ?>

<h2 id="https">Turn HTTPS on</h2>
<p>It is a switch in the details of the site, or one command:</p>
<?= term([
    ['c' => 'cipi-local secure shop'],
    ['o' => [['ok', 'ok']], 'd' => 300],
    ['c' => 'curl -sI https://shop.test | head -1'],
    ['o' => 'HTTP/2 200', 'd' => 600],
], ['title' => 'HTTPS']) ?>
<p>The browser shows the padlock, and <code>http://</code> goes to <code>https://</code>. For Laravel, set <code>APP_URL=https://shop.test</code> in the <code>.env</code>.</p>

<h2 id="database">Give it a database</h2>
<ol>
  <li><strong>Services</strong> › <strong>Add service</strong>, and pick MySQL, MariaDB or PostgreSQL.</li>
  <li><strong>New database</strong>.</li>
  <li><strong>Copy for .env</strong>, and paste it in the project.</li>
</ol>
<?= shot('services', 'MySQL in Cipi: its databases, and the lines of the .env for the one you pick') ?>
<p>In a terminal: <code>cipi-local service install mysql 8.4</code>, then <code>cipi-local db create mysql shop</code>.</p>

<h2 id="mail">See the mail it sends</h2>
<p>Point the project at Cipi’s own mail server and every message it sends shows up on the <strong>Mail</strong> page, instead of reaching somebody:</p>
<?= code("MAIL_MAILER=smtp\nMAIL_HOST=127.0.0.1\nMAIL_PORT=2525\nMAIL_ENCRYPTION=null", 'dotenv') ?>

<h2 id="next">What next</h2>
<?= cards([
    ['/docs/project-file/', 'Write it down', 'A .cipi.toml, so that a colleague gets the same site with one command.', 'code'],
    ['/docs/processes/', 'Vite and the queue', 'Start with the site, stop when you leave it alone.', 'refresh'],
    ['/docs/insights/', 'Look at the queries', 'Cipi times every request and finds the N+1.', 'gauge'],
    ['/docs/sharing/', 'Show it to someone', 'A public link, with a password if you want.', 'share'],
]) ?>
<?php },
];
