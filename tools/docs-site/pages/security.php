<?php

return [
    'path' => '/docs/security/',
    'title' => 'Security of your sites',
    'nav' => 'Security',
    'description' => 'Cipi Desktop looks at your local Laravel and WordPress sites all day: vulnerable packages, secrets in the code, open settings, risky code. With why it matters and how to fix it.',
    'lead' => 'Cipi goes through your sites one after the other while you do something else, and tells you when there is something new: what it is, why it matters, and what to change.',
    'og' => ['title' => 'What is not safe, {and where}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('security') ?>
<h2 id="watch">Turn it on</h2>
<p>The watch is off until you turn it on. Then you choose how often, from every hour to every week, and which sites. It also looks again when something changes: the packages, the settings, the plugins, a new commit. Until then, <strong>Look at all now</strong> does it once.</p>

<h2 id="stages">What it looks at</h2>
<?= table(['', ''], [
    ['<strong>Packages</strong>', 'Known vulnerabilities, versions nobody fixes any more, WordPress plugins that were taken down'],
    ['<strong>Secrets</strong>', 'Keys and passwords written in the code, or an <code>.env</code> that Git keeps'],
    ['<strong>Settings</strong>', '<code>.env</code>, <code>wp-config.php</code>, and who can write to the files'],
    ['<strong>Code</strong>', 'What the site does with what a visitor sends, and the traces of a break-in'],
    ['<strong>From outside</strong>', 'What it answers to somebody who asks for <code>.env</code>, <code>.git</code> or a backup'],
]) ?>
<p>Laravel is read by <a href="https://checkpoint.web.ap.it">Checkpoint</a>: Cipi has a copy of its own, nothing is added to your project and the app is not started. WordPress is compared with what WordPress.org released.</p>

<h2 id="solve">Solve a problem</h2>
<?= shot('security-site', 'A problem opened: the line of the code, why it matters, what to do, and the ways to do it') ?>
<p>Open it, and take the shortest way: the <strong>file</strong> at its line, the <strong>command</strong> in the terminal of the site, or the <strong>assistant</strong> with all it has to know. If it is fine as it is, <strong>Leave it alone</strong> takes it away and asks why.</p>
<p>What is right only on your computer, such as <code>APP_DEBUG=true</code>, is listed apart, under <strong>Only once it is online</strong>.</p>

<h2 id="leaves">What leaves your computer</h2>
<p>The code does not. The names and versions of the packages are asked of osv.dev, Packagist, php.net, endoflife.date and WordPress.org.</p>
<?= callout('<p>It finds what is known, and what is written badly in one place. It does not replace somebody who tries to get in.</p>') ?>
<?= guide('guide/security.md', 'The whole guide:') ?>
<?php },
];
