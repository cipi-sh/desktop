<?php

return [
    'path' => '/docs/code/',
    'title' => 'The editor of a site',
    'nav' => 'Code',
    'description' => 'An editor inside Cipi Desktop that reads your PHP project: go to a class, find its usages, rename it everywhere, format on save, with the keys of VS Code and a terminal with the right PHP.',
    'lead' => 'The files of a site, a terminal and an assistant, in the window where the site already is. For the change that is not worth opening another program for, and for some that are.',
    'og' => ['title' => 'An editor {where the site is}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('code') ?>
<h2 id="files">Files, tabs, search</h2>
<p>Open a site and choose <strong>Code</strong>. Each file says what Git knows of it, and a right click has the rest: new, rename, move to the trash, a terminal there.</p>
<?= table(['Keys', ''], [
    ['<kbd>⌘</kbd> <kbd>P</kbd>', 'Go to a file; <code>:20</code> after the name goes to the line'],
    ['<kbd>⌘</kbd> <kbd>T</kbd>', 'Go to a class or a method'],
    ['<kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>F</kbd>', 'Search in every file, and replace'],
    ['<kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>P</kbd>', 'Every command, by name'],
    ['<kbd>⌘</kbd> <kbd>S</kbd>', 'Save. PHP is checked, and a mistake is marked at its line'],
]) ?>
<p>The keys are the ones of VS Code: to comment a block, move a line, put a cursor on each match. <kbd>⌘</kbd> <kbd>K</kbd> <kbd>⌘</kbd> <kbd>S</kbd> lists them all.</p>
<p>On Linux, <kbd>Ctrl</kbd> in place of <kbd>⌘</kbd>. What you have not saved is still there if you close Cipi. If another program changed the file in the meantime, you see both versions and choose.</p>

<h2 id="around">It reads the code</h2>
<?= shot('code-editor', 'A controller in the editor, with the hierarchy of its class on the left') ?>
<p><kbd>⌘</kbd> click on a class, a method, a view or a route goes to where it is defined. <kbd>⇧</kbd> <kbd>F12</kbd> finds where it is used, and <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>H</kbd> what it inherits from and what inherits from it. In full for PHP and Laravel; by names and imports for Go, Rust, JavaScript, TypeScript, Vue, Python, Ruby and Java.</p>
<p>Rename a class or a method everywhere, move it to another namespace, extract a variable or a method, write the methods an interface asks for. You see every line before it changes, and one click takes it all back.</p>

<h2 id="format">It formats, if you want</h2>
<p>When you save: Go from the start, the others when you turn them on. It uses what the project has, Pint, PHP CS Fixer, Prettier, Biome, gofmt, rustfmt, Ruff and others. <strong>Settings</strong> › <strong>Code editor</strong> has the tool and the rules for each language, and a switch for one site or for all.</p>

<h2 id="terminal">The terminal</h2>
<p>It opens in the folder of the site, with its PHP and its Node. <strong>Run</strong> has the usual commands of the framework, and the scripts of <code>composer.json</code> and <code>package.json</code>.</p>

<h2 id="env">The .env</h2>
<p>The settings by group, with the secret ones hidden until you ask. Above them is what does not fit how the site is served, an <code>APP_URL</code> with another address for example, with a button that corrects it. In WordPress the same page is for <code>wp-config.php</code>.</p>
<?= shot('site-env', 'The .env of a site by group, with the secret values hidden') ?>

<h2 id="assistant">The assistant</h2>
<p>The panel on the right is <a href="/docs/assistant/">Claude Code, Codex or Cursor</a>, working on these files.</p>

<h2 id="yours">Your own editor</h2>
<p><strong>Open in your IDE</strong>, above the file, opens it there at the same line. Without an IDE it goes to the text editor of the computer, or to the terminal.</p>
<?= guide('guide/code-editor.md', 'The whole guide:') ?>
<?php },
];
