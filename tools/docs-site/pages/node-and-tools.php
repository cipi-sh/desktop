<?php

return [
    'path' => '/docs/node-and-tools/',
    'title' => 'Node and the other tools',
    'description' => 'Node.js per project from .nvmrc, plus Composer, Bun, pnpm, the Laravel installer, WP-CLI, Go and Rust, installed by Cipi Desktop without Homebrew or nvm.',
    'lead' => 'Node, Composer, Bun, WP-CLI: Cipi installs the tools a PHP project reaches for, in a folder of its own, and takes them away as cleanly.',
    'og' => ['title' => 'Node per project, {no nvm}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<h2 id="node">Node, as the project asks</h2>
<?= shot('node', 'The Node page: the releases installed, which sites use each one, and how a site picks its Node') ?>
<p>Releases of Node live side by side. For each project Cipi looks, in this order, at:</p>
<ol>
  <li>its <code>.nvmrc</code>;</li>
  <li>its <code>.node-version</code>;</li>
  <li>what you chose for the site;</li>
  <li>the default.</li>
</ol>
<?= code("cipi-local install tool node 24\ncipi-local install tool node lts/jod\ncipi-local node use 24                 # the default\ncipi-local node use 22 --site blog     # only this site") ?>
<p>In a terminal, plain <code>node</code> and <code>npm</code> are the default. <code>cipi-local exec npm run build</code> uses the one of the project you are in.</p>

<h2 id="tools">The others</h2>
<?= shot('tooling', 'The Tooling page: Composer, the Laravel installer, pnpm, Bun, Go and the tunnels, with their versions and updates') ?>
<?= table(['Tool', 'To install it', 'Gives you'], [
    ['Composer', '<code>composer</code>', '<code>composer</code>'],
    ['Laravel installer', '<code>laravel</code>', '<code>laravel</code>'],
    ['WP-CLI', '<code>wp-cli</code>', '<code>wp</code>'],
    ['Bun, pnpm', '<code>bun</code>, <code>pnpm</code>', '<code>bun</code>, <code>bunx</code>, <code>pnpm</code>, <code>pnpx</code>'],
    ['Go', '<code>go</code>', '<code>go</code>, <code>gofmt</code>'],
    ['Rust', '<code>rustup</code>', '<code>rustup</code>, <code>cargo</code>, <code>rustc</code>'],
    ['Tunnels', '<code>cloudflared</code>, <code>ngrok</code>, <code>zrok</code>', 'the same names; <code>zrok2</code> for zrok'],
    ['Adminer', '<code>adminer</code>', 'the database manager, at <code>adminer.test</code>'],
    ['Cipi CLI', '<code>cipi-cli</code>', '<code>cipi-cli</code>, for servers with Cipi'],
]) ?>
<?= code("cipi-local install tool composer\ncipi-local tools                       # what is there, and what is not") ?>
<h2 id="composer">Composer</h2>
<p>You get the newest, and Cipi says when there is a newer one. A project that needs another version gets it, and Composer stays there until you change it:</p>
<?= code("cipi-local install tool composer 2.8.12\ncipi-local install tool composer            # back to the newest") ?>
<p>In the app it is in <strong>PHP</strong> › <strong>In your terminal</strong>, with the list of versions. It runs on the <a href="/docs/php/#terminal">PHP of the folder</a>, so it installs the packages that fit the site.</p>

<h2 id="yours">The ones you had</h2>
<p>A tool you installed yourself is found and used, marked <strong>External</strong>. Updates are announced, never installed behind your back.</p>
<?= guide('guide/tooling.md', 'Tool by tool:') ?>
<?php },
];
