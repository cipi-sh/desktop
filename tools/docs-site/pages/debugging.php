<?php

return [
    'path' => '/docs/debugging/',
    'title' => 'Xdebug, coverage and Tinker',
    'nav' => 'Debugging',
    'description' => 'Turn Xdebug on for one PHP version with a switch in Cipi Desktop, set up VS Code or PhpStorm, run tests with coverage and try code against a Laravel app.',
    'lead' => 'Xdebug is on the version you are debugging and only there, so the rest of your sites stay fast. Coverage is a command.',
    'og' => ['title' => 'Xdebug {is a switch}', 'kicker' => 'Docs · See what happens'],
    'body' => function () { ?>
<h2 id="xdebug">Xdebug</h2>
<?= term([
    ['c' => 'cipi-local xdebug on 8.4'],
    ['o' => ['PHP 8.4 (default)  ', ['on', 'ok'], '   modes: debug  start: always'], 'd' => 900],
    ['o' => 'Your IDE should listen on port 9003 by default'],
    ['o' => [['# set a breakpoint, load the page', 'dim']], 'd' => 900],
    ['c' => 'cipi-local xdebug off 8.4'],
], ['title' => 'Xdebug']) ?>
<p>Or the switch on the <strong>PHP</strong> page. It works on PHP 8.2 to 8.5, and on 8.6 <a href="/docs/php/#versions">when Xdebug is out for it</a>. While it is off it is not loaded at all, so it costs nothing.</p>

<h3 id="vscode">VS Code</h3>
<p>Install the <strong>PHP Debug</strong> extension, add this file to the project, and start <em>Listen for Xdebug</em>.</p>
<?= code(<<<'TXT'
{
  "version": "0.2.0",
  "configurations": [
    { "name": "Listen for Xdebug", "type": "php", "request": "launch", "port": 9003 }
  ]
}
TXT, 'json', '.vscode/launch.json') ?>
<h3 id="phpstorm">PhpStorm</h3>
<p>Click <strong>Start Listening for PHP Debug Connections</strong> and load the page. It asks once whether to accept the connection.</p>
<p>In both, there are <strong>no paths to map</strong>: PHP runs on the same files you are editing.</p>

<h3 id="trigger">Only when you ask</h3>
<p>By default every request looks for your editor. With <code>--trigger</code> only those that carry <code>XDEBUG_TRIGGER</code> do, in the address or from a browser extension:</p>
<?= code("cipi-local xdebug on 8.4 --trigger\ncipi-local xdebug on 8.4 --mode debug,develop") ?>
<p>The other modes are there too: <code>profile</code> and <code>trace</code> write a file for each request, so use them with <code>--trigger</code>.</p>

<h2 id="coverage">Coverage</h2>
<p>Every version from 8.2 comes with <code>pcov</code>, which is loaded only by these commands:</p>
<?= code("cipi-local coverage artisan test --coverage\ncipi-local coverage vendor/bin/phpunit --coverage-text\nphp8.4cover vendor/bin/pest --coverage     # on a version you choose") ?>

<h2 id="tinker">Tinker</h2>
<p>A line of code inside a Laravel application, on the PHP of its site. In the app, <strong>⋯</strong> › <strong>Tinker</strong>, which remembers the last ones.</p>
<?= term([
    ['c' => "cipi-local tinker -e 'User::count()'", 'p' => '~/Sites/shop $'],
    ['o' => '42', 'd' => 700],
], ['title' => 'Tinker', 'prompt' => '~/Sites/shop $']) ?>
<?= guide('guide/xdebug.md', 'Modes, ports, profiles:') ?>
<?php },
];
