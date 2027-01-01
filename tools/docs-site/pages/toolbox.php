<?php

return [
    'path' => '/docs/toolbox/',
    'title' => 'The toolbox',
    'nav' => 'Toolbox',
    'description' => 'Check a site or a project, read a certificate, decode a token, write a cron line, turn curl into Laravel: the small tools of every day, on your computer.',
    'lead' => 'The JWT you were about to paste in a stranger’s website, the cron line you never remember. They are here, and what you type stays here.',
    'og' => ['title' => 'Stop pasting tokens {into websites}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= film('toolbox') ?>
<h2 id="find">Paste what you have</h2>
<p>The first page is one box. Write a word, or paste what you have in your hands: a JWT, a <code>curl</code>, a date, a hash, a domain. It says what it looks like and which tools read it, and <kbd>Enter</kbd> opens the tool with your text in it. What you paste is read on this computer.</p>
<p>The star on a tool keeps it on top. Under its title, each tool says what it sends and to whom. Most send nothing. <kbd>⌘</kbd> <kbd>K</kbd> (<kbd>Ctrl</kbd> <kbd>K</kbd> on Linux) opens one by name, or by a word such as <code>base64</code>.</p>

<h2 id="site">Check a site</h2>
<?= shot('site-check', 'The check of a page: points for security, speed, search, accessibility and privacy, and what to fix first') ?>
<p>Security, speed, search, accessibility, privacy, and what to fix first. It works on a public address and on a <code>.test</code> one, before anybody else sees it. The report copies as Markdown.</p>

<h2 id="project">Check a project</h2>
<p>Packages with a known hole and the version that closes it; how long your PHP and your Laravel are still supported; what is in <code>.env.example</code> and not in <code>.env</code>. Of your <code>.env</code> it reads the names, never the values.</p>

<h2 id="others">The rest</h2>
<?= table(['', ''], [
    ['<strong>Look up</strong>', 'DNS and mail records (SPF, DKIM, DMARC), a certificate, an HTTP request from a pasted <code>curl</code>, who holds a port'],
    ['<strong>Convert</strong>', 'Base64, URL, JSON and PHP arrays, <code>curl</code> to the <code>Http</code> facade, dates, upper and lower case in all their forms'],
    ['<strong>Generate</strong>', '<code>APP_KEY</code>, passwords, UUID and ULID, hashes, QR codes'],
    ['<strong>Try</strong>', 'A cron line, a regular expression, a JWT, a password against its hash, two texts side by side'],
]) ?>
<p>Passwords, secrets and tokens are forgotten when you leave the page.</p>
<?= guide('guide/toolbox.md', 'Every tool:') ?>
<?php },
];
