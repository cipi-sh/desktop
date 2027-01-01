<?php

return [
    'path' => '/docs/',
    'title' => 'What Cipi Desktop is',
    'nav' => 'What it is',
    'description' => 'A local PHP environment for macOS and Linux, and the tools of a project beside it: editor, AI assistant, databases, SSH, API client, security. Without containers.',
    'lead' => 'An app that serves the projects on your computer at addresses such as <code>shop.test</code>, with the PHP each one needs and the databases behind them. And beside them, in the same window, the tools you would open ten other apps for.',
    'og' => ['title' => 'Your projects, {and all they ask for}', 'kicker' => 'Docs'],
    'body' => function () { ?>
<p>You tell Cipi where you keep your projects. From then on every folder in there is a site: the name of the folder, then <code>.test</code>. It finds out what the project is, serves the right directory, runs it on the PHP you choose and gives it a certificate your browser trusts.</p>
<?= shot('sites', 'The Sites page: ten projects, each with its address, its PHP and Node versions, its framework and HTTPS') ?>

<h2 id="box">What is in it</h2>
<?= table(['Part', 'What you get'], [
    ['<a href="/docs/sites/">Sites</a>', 'A <code>.test</code> address for every project, more domains and wildcards, <a href="/docs/https/">HTTPS</a>, headers and routing rules'],
    ['<a href="/docs/php/">PHP</a> and <a href="/docs/node-and-tools/">Node</a>', 'PHP 8.2 to 8.6 side by side, 7.4 to 8.1 if you ask for them, one per site; Node from the <code>.nvmrc</code> of the project; Composer, Bun, pnpm, WP-CLI'],
    ['<a href="/docs/services/">Services</a>', 'MySQL, MariaDB, PostgreSQL, Redis, MongoDB, Meilisearch, S3 storage and Reverb, as normal programs of your computer'],
    ['<a href="/docs/mail/">Mail</a>', 'What your projects send is caught here and never leaves'],
    ['<a href="/docs/insights/">Insights</a>', 'Every request timed; N+1, repeated and slow queries found; dumps and logs as they happen'],
    ['<a href="/docs/debugging/">Debugging</a>', 'Xdebug with a switch, coverage with a command, code against a Laravel app'],
    ['<a href="/docs/sharing/">Sharing</a>', 'A public link through Cloudflare, ngrok or zrok; a <a href="/docs/lan/">code to scan</a> for a phone on your network'],
    ['<a href="/docs/project-file/">One file per project</a>', '<code>.cipi.toml</code>: a colleague clones it, runs <code>cipi-local init</code>, and has the same site'],
]) ?>

<h2 id="beside">What is beside it</h2>
<p>Each of these has its place in the left column, and they know the same projects.</p>
<?= table(['Part', 'What you get'], [
    ['<a href="/docs/setup/">The wizard</a>', 'Sets up a project that was just cloned: packages, <code>.env</code>, database, mail, queue, scheduled tasks'],
    ['<a href="/docs/code/">Code</a>', 'The files of a site, a terminal with its PHP, its <code>.env</code> by group'],
    ['<a href="/docs/assistant/">The assistant</a>', 'Claude Code, Codex or Cursor with the account you have, on one site or on all of them'],
    ['<a href="/docs/brief/">Brief</a>, <a href="/docs/tasks/">Tasks</a>, <a href="/docs/project-docs/">Docs</a>', 'What a project has to do, what is left, and how it works: text files in its repository'],
    ['<a href="/docs/online/">Online</a>', 'What is on the server and what is not, and the online database here without the personal data'],
    ['<a href="/docs/security/">Security</a>', 'Your sites looked at all day, with what to change and why'],
    ['<a href="/docs/ssh/">SSH</a>, <a href="/docs/database-client/">Databases</a>, <a href="/docs/vault/">Passwords</a>', 'Your servers by name, their databases, and what opens them in one encrypted file'],
    ['<a href="/docs/api/">API</a>', 'Requests and collections, with the OpenAPI file of your sites found by itself'],
    ['<a href="/docs/git/">Git</a>, <a href="/docs/images/">Images</a>, <a href="/docs/toolbox/">Toolbox</a>', 'What each repository waits for, lighter pictures, and the small tools of every day'],
]) ?>

<h2 id="alone">On its own, or with Cipi servers</h2>
<p>Cipi Desktop is part of <a href="https://cipi.sh/">Cipi</a>, the deploy platform for PHP. <strong>You do not need a Cipi server to use it</strong>, nor an account of any kind: this site is about the app on its own, as your local environment.</p>
<p>If you have servers with Cipi, the same app <a href="/docs/servers/">runs them too</a>. That part stays out of the way until you connect one.</p>

<h2 id="how">How it is made</h2>
<p>A small service, <code>cipid</code>, does the work: it answers your browser, resolves the <code>.test</code> names, starts PHP and the databases. It runs as you, never as root. The app and the <code>cipi-local</code> command both talk to it, so what you change in one is there in the other. <a href="/docs/how-it-works/">How it works</a> has the whole picture.</p>
<p>It is open source under the MIT licence, and it is based on <a href="https://github.com/forjedio/yerd">Yerd</a> by Forjed.</p>

<h2 id="start">Where to start</h2>
<?= cards([
    ['/try/', 'Try it here', 'The app in the browser, on made-up projects.', 'pointer'],
    ['/docs/install/', 'Install it', 'macOS or Linux, with the app or without.', 'laptop'],
    ['/docs/first-site/', 'Your first site', 'From a folder to an address in the browser.', 'rocket'],
    ['/docs/coming-from/', 'Coming from another tool', 'Herd, Valet, Lerd, Flock or EnvKit: bring your sites.', 'swap'],
    ['/docs/compare/', 'Compare', 'What the others do better, and what this does.', 'gauge'],
]) ?>
<?php },
];
