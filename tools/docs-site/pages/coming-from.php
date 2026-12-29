<?php

return [
    'path' => '/docs/coming-from/',
    'title' => 'Coming from another tool',
    'nav' => 'Coming from Herd, Valet…',
    'description' => 'Bring your sites from Laravel Herd, Laravel Valet, Lerd, Flock or EnvKit into Cipi Desktop: PHP versions, HTTPS, domains, services. The other tool stays as it is.',
    'lead' => 'You have Herd, Valet, Lerd, Flock or EnvKit, and thirty projects set up the way you like. Cipi reads how, shows you what it would do, and does it when you say so.',
    'og' => ['title' => 'Bring your sites {from Herd, Valet, Lerd}', 'kicker' => 'Docs · Start'],
    'body' => function () { ?>
<p>The files of the other tool are <strong>only read</strong>. Cipi does not edit, stop or uninstall anything, so you can try it for a week and go back.</p>

<h2 id="all">Every site at once</h2>
<p>For Herd and Valet (on a Mac), Lerd and Flock: <strong>Sites</strong> › <strong>Import from…</strong>, or</p>
<?= code('cipi-local migrate herd') ?>
<p>In place of <code>herd</code>: <code>valet</code>, <code>lerd</code> or <code>flock</code>. You first see the plan, and nothing changes until you accept it:</p>
<ul>
  <li>the <strong>folders</strong> Cipi would park, and the sites it would link;</li>
  <li>for each site, whether a <a href="/docs/project-file/"><code>.cipi.toml</code></a> is written, or the one it already has is applied;</li>
  <li>the <strong>proxies</strong>, made again with their HTTPS;</li>
  <li>the <strong>conflicts</strong>, such as a name that is taken. Those sites are skipped, the others go on.</li>
</ul>

<h2 id="one">One project at a time</h2>
<p>This works for EnvKit too, and it is the careful way. <strong>New site</strong> › <strong>Existing folder</strong>, choose the project, and a line says that another tool knows it, with <strong>Import them</strong> and a preview of the file Cipi would write. In a terminal:</p>
<?= code("cd ~/Code/shop\ncipi-local init", 'bash') ?>

<h2 id="what">What comes along</h2>
<?= table(['From', 'Imported', 'Listed as left out'], [
    ['<strong>Herd</strong>', 'Name, PHP, HTTPS, aliases, services of <code>herd.yml</code>', 'Workspaces, integrations, application server'],
    ['<strong>Valet</strong>', 'Name, PHP, HTTPS, extra links', 'A <code>LocalValetDriver.php</code> of yours'],
    ['<strong>Lerd</strong>', 'PHP, Node, HTTPS, domains, services, queue, schedule and Horizon workers', 'Container settings, FrankenPHP, Reverb and Stripe workers, custom services'],
    ['<strong>Flock</strong>', 'PHP, Node, HTTPS, aliases and subdomains', 'Sites that are not PHP, workers, web root'],
    ['<strong>EnvKit</strong>', 'PHP, extensions, domains, database engines, processes, scheduler, queue', '<code>php.ini</code> values, tasks, hooks'],
]) ?>
<p>What Cipi has no equivalent for is <strong>listed with the reason</strong>, so nothing goes missing in silence. Commands to run, such as a queue worker, are shown in full and imported only if you allow them.</p>
<?= callout('<p><strong>Databases do not move by themselves.</strong> Export them from the old tool, then import the file in <strong>Services</strong> or with <code>cipi-local db import mysql shop shop.sql.gz</code>.</p>', 'warn') ?>

<h2 id="ports">Two tools, one port</h2>
<p>Only one program at a time can answer on ports 80 and 443. While the other tool runs, Cipi serves on 8080 and 8443, and <a href="/docs/doctor/">Doctor</a> says who holds the ports. When you are ready to switch:</p>
<ol>
  <li><strong>Import first.</strong> The import reads files that an uninstaller deletes.</li>
  <li><strong>Stop the other tool</strong>, and turn off its start at login.</li>
  <li>In Cipi, <strong>Doctor</strong> › <strong>Fix</strong> beside <em>Ports 80 and 443</em>, or <code>sudo cipi-local elevate</code>.</li>
  <li>If <code>php</code> in the terminal is still the old one, <a href="/docs/php/#first">put Cipi’s first</a>.</li>
</ol>
<p>On a Mac, if the other tool had taken <code>.test</code>, Cipi keeps a copy of that setting and puts it back when you uninstall. A Mac with a few years of Homebrew, Valet and MAMP on it may want <a href="https://cipi.sh/docs/desktop-clean-mac">a clean-up first</a>.</p>

<h2 id="yerd">From Yerd</h2>
<p>Cipi Desktop is <a href="https://github.com/forjedio/yerd">based on Yerd</a>, and the two work alike. There is no bulk import: park the same folders, link the same sites, and copy a <code>.yerd.toml</code> by hand into a <code>.cipi.toml</code>. Keep one of the two running at a time, for the ports.</p>
<?= guide('guide/importing-from-other-tools.md', 'The whole guide, tool by tool:') ?>
<?php },
];
