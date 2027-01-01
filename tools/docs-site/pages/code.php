<?php

return [
    'path' => '/docs/code/',
    'title' => 'The editor of a site',
    'nav' => 'Code',
    'description' => 'Edit a PHP project inside Cipi Desktop: files, tabs, search and replace, terminals with the right PHP, the .env by group, and a diff with the last commit.',
    'lead' => 'The files of a site, a terminal and an assistant, in the window where the site already is. For the change that is not worth opening another program for, and for some that are.',
    'og' => ['title' => 'The change that took {longer to open}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('code') ?>
<h2 id="files">Files, tabs, search</h2>
<p>Open a site and choose <strong>Code</strong>. Each file says what Git knows of it, and a right click has the rest: new, rename, move to the trash, a terminal there.</p>
<?= table(['Keys', ''], [
    ['<kbd>⌘</kbd> <kbd>P</kbd>', 'Go to a file; <code>:20</code> after the name goes to the line'],
    ['<kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>F</kbd>', 'Search in every file, and replace'],
    ['<kbd>⌘</kbd> <kbd>S</kbd>', 'Save. PHP is checked, and a mistake is marked at its line'],
]) ?>
<p>On Linux, <kbd>Ctrl</kbd> in place of <kbd>⌘</kbd>. What you have not saved is still there if you close Cipi. If another program changed the file in the meantime, you see both versions and choose.</p>

<h2 id="terminal">The terminal</h2>
<p>It opens in the folder of the site, with its PHP and its Node. <strong>Run</strong> has the usual commands of the framework, and the scripts of <code>composer.json</code> and <code>package.json</code>.</p>

<h2 id="env">The .env</h2>
<p>The settings by group, with the secret ones hidden until you ask. Above them is what does not fit how the site is served, an <code>APP_URL</code> with another address for example, with a button that corrects it. In WordPress the same page is for <code>wp-config.php</code>.</p>
<?= shot('site-env', 'The .env of a site by group, with the secret values hidden') ?>

<h2 id="assistant">The assistant</h2>
<p>The panel on the right is <a href="/docs/assistant/">Claude Code, Codex or Cursor</a>, working on these files.</p>

<h2 id="yours">Your own editor</h2>
<p>It is one click away, in the <strong>⋯</strong> of the site. The files are the same.</p>
<?= guide('guide/site-page.md', 'The whole guide:') ?>
<?php },
];
