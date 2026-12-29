<?php

return [
    'path' => '/docs/cli/',
    'title' => 'In the terminal',
    'nav' => 'The cipi-local command',
    'description' => 'The cipi-local command does what the app does: sites, PHP, HTTPS, databases, mail, tunnels. The commands of every day, JSON output and exit codes for scripts.',
    'lead' => '<code>cipi-local</code> does what the app does, and the two see the same things. Use the one that is under your hands.',
    'og' => ['title' => 'cipi-local, {all of it}', 'kicker' => 'Docs · Terminal and agents'],
    'body' => function () { ?>
<h2 id="everyday">The ones you use</h2>
<?= table(['To', 'Type'], [
    ['See the sites', '<code>cipi-local sites</code>'],
    ['Serve a folder of projects, or one', '<code>cipi-local park ~/Sites</code> · <code>cipi-local link invoices</code>'],
    ['Apply the file of a project', '<code>cipi-local init</code>'],
    ['Change the PHP of a site', '<code>cipi-local use shop 8.3</code>'],
    ['See which PHP runs here, or try another in this terminal', '<code>cipi-local use</code> · <code>cipi-local use 8.4 --terminal</code>'],
    ['Turn HTTPS on', '<code>cipi-local secure shop</code>'],
    ['Run something on the Node of the project', '<code>cipi-local exec npm ci</code>'],
    ['Make a database, or a copy of it', '<code>cipi-local db create mysql shop</code> · <code>cipi-local db snapshot create mysql shop</code>'],
    ['Read the mail', '<code>cipi-local mail list</code>'],
    ['Give out a link', '<code>cipi-local tunnel share shop</code>'],
    ['Find out what is wrong', '<code>cipi-local doctor</code>'],
]) ?>

<h2 id="all">All of them</h2>
<?= table(['Group', 'Commands'], [
    ['Sites', '<code>sites</code> <code>park</code> <code>unpark</code> <code>link</code> <code>unlink</code> <code>root</code> <code>front-controller</code> <code>domain</code> <code>route</code> <code>header</code> <code>proxy</code>'],
    ['Project', '<code>init</code> <code>processes</code> <code>packages</code> <code>migrate</code> <code>laravel-rust</code> <code>laravel-go</code>'],
    ['PHP and Node', '<code>use</code> <code>install</code> <code>update</code> <code>uninstall</code> <code>list</code> <code>php</code> <code>node</code> <code>tools</code> <code>exec</code> <code>which</code> <code>tinker</code> <code>xdebug</code> <code>coverage</code>'],
    ['Services', '<code>services</code> <code>service</code> <code>db</code> <code>s3</code> <code>adminer</code> <code>mail</code>'],
    ['Sharing', '<code>tunnel</code> <code>lan</code> <code>remote-setup</code>'],
    ['This computer', '<code>status</code> <code>doctor</code> <code>secure</code> <code>unsecure</code> <code>elevate</code> <code>unelevate</code> <code>tld</code> <code>path</code> <code>network</code> <code>daemon</code> <code>restart</code> <code>mcp</code>'],
]) ?>
<p>Each one explains itself with <code>--help</code>.</p>

<h2 id="scripts">In a script</h2>
<p><code>--json</code> works on every command except <code>exec</code> and <code>coverage</code>, which pass everything on.</p>
<?= code("cipi-local sites --json\ncipi-local doctor --json || echo 'something needs you'") ?>
<?= table(['It ends with', 'When'], [
    ['<code>0</code>', 'It went well'],
    ['<code>1</code>', 'It did not, or <code>doctor</code> found a problem'],
    ['<code>2</code>', 'Something you typed is not valid'],
    ['<code>69</code>', 'The service is not running'],
    ['<code>74</code>', 'Something else went wrong while talking to it'],
]) ?>

<h2 id="sudo">When it wants sudo</h2>
<p>Only for what the system guards: <code>elevate</code>, <code>unelevate</code>, <code>tld</code>, <code>uninstall</code>. Everything else is yours, and must not be run as root.</p>

<h2 id="name">Why cipi-local</h2>
<p><code>cipi</code> is the command on a <a href="https://cipi.sh/">server</a>, and <code>cipi-cli</code> the one that talks to it from here. This one is for your computer.</p>
<?= guide('cli/README.md', 'Every command, every option:') ?>
<?php },
];
