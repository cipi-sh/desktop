<?php

return [
    'path' => '/docs/mcp-servers/',
    'title' => 'MCP servers for your assistants',
    'nav' => 'MCP servers',
    'description' => 'Add MCP servers once and Claude Code, Codex and Cursor all have them: in every project or in one, your own scripts and folders included. Cipi tries them, signs in, and asks before one that came with a repository starts.',
    'lead' => 'An assistant knows your files. An MCP server gives it the rest: the errors in Sentry, a browser, the board, the stock of your warehouse. Add it once, and Claude Code, Codex and Cursor all have it.',
    'og' => ['title' => 'Give your assistant {your tools}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('mcp') ?>
<h2 id="where">For every project, or for one</h2>
<?= table(['Where', 'Who has it'], [
    ['<strong>Settings</strong> › <strong>MCP servers</strong>', 'Every project, and the AI Agent'],
    ['<strong>Settings</strong> in the page of a site', 'Only that project. Here you also turn off what it does not need'],
    ['<strong>The whole team</strong>, in a site', 'It goes in <code>.mcp.json</code>, for you to commit. Its secrets stay with you'],
]) ?>

<h2 id="add">Add one, also your own</h2>
<p><strong>Add a server</strong> takes it from wherever you have it. Cipi starts it, shows its tools, and opens your browser when it wants you to sign in.</p>
<ul>
  <li><strong>Paste</strong> an address, a command, or the JSON that its instructions give for another program.</li>
  <li><strong>Choose a file</strong>: your script, a program, an <code>.mcpb</code> bundle, or a file of settings.</li>
  <li><strong>Choose a folder</strong>: a server you are writing, in Node, Python or PHP. Cipi finds out how to start it.</li>
  <li><strong>Bring them</strong> from Claude Code, Claude Desktop, Codex, Cursor and VS Code.</li>
  <li><strong>From the project</strong>: Laravel Boost, and the servers you wrote with Laravel MCP.</li>
  <li><strong>Well known</strong>: Sentry, Linear, GitHub, Notion, Playwright and others.</li>
</ul>
<?= code(<<<'TXT'
https://mcp.sentry.dev/mcp
npx -y @playwright/mcp@latest
php /Users/you/mcp/warehouse.php
https://shop.test/mcp/orders
TXT, 'text', 'Anything like this can be pasted') ?>

<h2 id="asks">When it asks you</h2>
<p><strong>Use it without asking me</strong> is off when you add a server. Until you turn it on, Claude Code asks before each use, Codex has only the tools that say they just read, and Cursor, which cannot stop to ask, goes without. The conversation says so.</p>

<h2 id="cloned">What a repository brings</h2>
<p>A project you cloned can have a <code>.mcp.json</code>: commands written by somebody else, that would run on your computer. Cipi starts nothing from it before you look and say yes, and asks again when it changes.</p>
<?= callout('<p>Secrets and sign-ins are in the keychain of this computer, never in the project or in a command line.</p>') ?>
<p>For the other way round, an assistant outside Cipi that uses Cipi, see <a href="/docs/ai-agents/">AI agents</a>.</p>
<?= guide('guide/mcp-servers.md', 'The whole guide:') ?>
<?php },
];
