<?php

return [
    'path' => '/docs/project-file/',
    'title' => 'One file per project',
    'nav' => 'The project file',
    'description' => 'Commit a .cipi.toml and everybody gets the same site with cipi-local init: PHP and Node versions, HTTPS, domains, services, processes. Every key explained.',
    'lead' => 'The set-up of a project belongs with its code. Write it once in <code>.cipi.toml</code>, commit it, and whoever clones it types one command.',
    'og' => ['title' => 'Clone it. {cipi-local init.}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<?= term([
    ['c' => 'git clone git@github.com:acme/invoices.git && cd invoices'],
    ['o' => [["Cloning into 'invoices'…", 'dim']], 'd' => 500],
    ['c' => 'cipi-local init', 'p' => '~/Code/invoices $'],
    ['o' => 'Applying /home/dev/Code/invoices/.cipi.toml', 'd' => 400],
    ['o' => [['applied:', 'ok'], ' linked invoices'], 'd' => 300],
    ['o' => [['applied:', 'ok'], ' PHP 8.4'], 'd' => 200],
    ['o' => [['applied:', 'ok'], ' HTTPS on'], 'd' => 200],
    ['o' => [['applied:', 'ok'], ' domain api.invoices.test'], 'd' => 200],
    ['o' => [['installed:', 'ok'], ' mysql 8.4.13.1'], 'd' => 1300],
    ['o' => [['installed:', 'ok'], ' redis 9.2.2'], 'd' => 700],
    ['o' => 'done: 6 applied, 0 unchanged, 0 warning(s), 0 failed', 'd' => 300],
], ['title' => 'A colleague’s first day']) ?>
<h2 id="file">The file</h2>
<?= code(<<<'TXT'
name = "invoices"
php = "8.4"
secure = true
node = "24"
domains = ["api.invoices"]
extensions = ["redis"]

[services]
mysql = "8.4"
redis = "*"

[[processes]]
name = "vite"
command = "npm run dev"
ready = { file = "public/hot" }
TXT, 'toml') ?>
<p>Every key is optional, and an empty file is a valid one.</p>
<?= table(['Key', 'What it does'], [
    ['<code>name</code>', 'The address of the site. Without it, the name of the folder'],
    ['<code>php</code>', 'Its version, installed if it is missing'],
    ['<code>node</code>', 'A major, a full version, <code>"lts/*"</code> or a named LTS'],
    ['<code>secure</code>', 'HTTPS'],
    ['<code>domains</code>', 'More addresses, without the <code>.test</code>: <code>"admin.invoices"</code>, <code>"*.invoices"</code>'],
    ['<code>extensions</code>', 'PHP extensions the project needs. Cipi checks them and says if one is missing'],
    ['<code>[headers]</code>', 'Headers added to every response'],
    ['<code>[proxy_rules]</code>', 'A path and the port that answers it: <code>"/app" = "http://127.0.0.1:8080"</code>'],
    ['<code>[services]</code>', 'An engine and its version. <code>"8.4"</code> is any 8.4, <code>"*"</code> is any at all'],
    ['<code>[[processes]]</code>', 'Commands that run with the site: see <a href="/docs/processes/">Vite, queues and the rest</a>'],
    ['<code>idle_timeout</code>', 'Minutes without a visit before those commands stop'],
]) ?>
<p>A key Cipi does not know is an error that names it, so <code>phpp = "8.4"</code> does not pass in silence.</p>

<h2 id="write">Write one</h2>
<p>Run <code>cipi-local init</code> in a project without the file: it asks a few questions, with the answers of the site you already have, and shows the result before it writes it. From the app, <strong>⋯</strong> › <strong>Export to .cipi.toml</strong> writes it from the site as it is.</p>
<p>From then on, change the PHP or the domains of the site as you always do, and the file follows. Comments of yours are lost when it does.</p>

<h2 id="apply">What applying it does</h2>
<p>It adds and it updates; <strong>it never removes</strong>. A domain you added for yourself stays. Run it twice and the second time everything is <code>unchanged</code>. It creates no databases: that is <code>cipi-local db create mysql invoices</code>.</p>
<?= callout('<p>The commands in <code>[[processes]]</code> run on the computer of whoever applies the file. So Cipi prints each one in full and asks first, and asks again if somebody changes them. Read them, above all in a repository you do not know.</p>', 'warn') ?>
<?= guide('project-file.md', 'Every key, every rule:') ?>
<?php },
];
