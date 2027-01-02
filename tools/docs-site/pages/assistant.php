<?php

return [
    'path' => '/docs/assistant/',
    'title' => 'The assistant: Claude Code, Codex, Cursor',
    'nav' => 'The assistant',
    'description' => 'Use Claude Code, Codex or Cursor inside Cipi Desktop with your own subscription or API key: on one site, on the board, or on all your projects at once, with every change shown and undoable.',
    'lead' => 'The assistant you already pay for, in the places where you need it: beside the code of a site, on the board of a project, or in an area of its own that knows all of them.',
    'og' => ['title' => 'The assistant {you already pay for}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('agent') ?>
<h2 id="sign-in">Sign in</h2>
<p>Claude Code, Codex and Cursor, as their makers ship them. If one is not installed, Cipi installs it. Sign in with your subscription, or add an API key: it is kept in the keychain of this computer. You can have more accounts of the same one, yours and the one of your company.</p>

<h2 id="modes">How far it goes</h2>
<?= table(['Mode', ''], [
    ['<strong>Plan</strong>', 'Reads and proposes. Changes nothing'],
    ['<strong>Ask first</strong>', 'Asks before each change and each command'],
    ['<strong>Edit</strong>', 'Changes files by itself, asks before commands'],
    ['<strong>Autopilot</strong>', 'Goes to the end'],
]) ?>
<p>Not all of them can stop to ask, and Cipi says so where you choose. Every change shows its diff, and <strong>Undo</strong> puts the files back as they were before a message.</p>

<h2 id="site">In a site</h2>
<p>Write <code>@</code> for a file, paste a picture, select some code and send it. It reads the <a href="/docs/brief/">brief</a> and the <a href="/docs/project-docs/">docs</a> of the project by itself.</p>

<h2 id="tools">With your tools</h2>
<p>Your error tracker, a browser, the docs of a library, a server you wrote: add them once as <a href="/docs/mcp-servers/">MCP servers</a>, for every project or for one, and all three assistants have them.</p>

<h2 id="all">In all your projects</h2>
<p>The <strong>AI Agent</strong> area answers what no single site can: what is left to do in each, what is not pushed yet, which packages are old, where you did this already. <strong>All the projects</strong>, above the conversation, limits it to some of them.</p>
<p><strong>Runs Cipi</strong> lets it use Cipi as well: sites, databases, logs, the mail that was caught. It is off until you turn it on.</p>
<?= callout('<p>What you write, and the files the assistant reads, go to the company that makes it, with your account. With a <a href="/docs/local-models/">model that runs on your computer</a>, for Claude Code and Codex, they go nowhere.</p>') ?>

<h2 id="outside">From outside Cipi</h2>
<p>An assistant that runs in your terminal or in your editor can use Cipi too, through MCP: see <a href="/docs/ai-agents/">AI agents</a>.</p>
<?= guide('guide/ai-agent.md', 'The whole guide:') ?>
<?php },
];
