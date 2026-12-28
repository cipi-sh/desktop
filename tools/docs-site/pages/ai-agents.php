<?php

return [
    'path' => '/docs/ai-agents/',
    'title' => 'AI agents',
    'description' => 'An MCP server for Claude Code, Cursor and the others: an agent creates sites, sets PHP, reads mail, dumps and slow queries on your computer. Off by default.',
    'lead' => 'Your agent writes the code. With this it can also open the site, read the mail it sent and find the slow query, instead of asking you to.',
    'og' => ['title' => 'Let the agent {see the result}', 'kicker' => 'Docs · Terminal and agents'],
    'body' => function () { ?>
<h2 id="on">Turn it on</h2>
<p>It is off until you say so: <strong>Settings</strong> › <strong>Integrations and security</strong> › <strong>AI agents (MCP)</strong>. Then tell your agent, once.</p>
<?= code('claude mcp add --scope user cipi-local -- cipi-local mcp', 'bash', 'Claude Code') ?>
<?= code(<<<'TXT'
{
  "mcpServers": {
    "cipi-local": {
      "command": "cipi-local",
      "args": ["mcp"]
    }
  }
}
TXT, 'json', 'Cursor, VS Code and others') ?>

<h2 id="ask">Then ask</h2>
<ul>
  <li><em>“Make a Laravel site called crm, with a MySQL database.”</em></li>
  <li><em>“Open the orders page and tell me why it is slow.”</em> It reads the queries that <a href="/docs/insights/">Insights</a> recorded.</li>
  <li><em>“Send the password reset and check the mail.”</em></li>
  <li><em>“Take a snapshot, then try the migration.”</em></li>
  <li><em>“The queue is stuck: look at the log of the worker.”</em></li>
</ul>

<h2 id="can">What it can and cannot do</h2>
<?= table(['It can', 'It cannot'], [
    ['Create and link sites, set PHP, HTTPS and domains', 'Remove a site, or stop serving a folder'],
    ['Create a database and take a snapshot', 'Drop a database, or restore one'],
    ['Start and restart services and processes', 'Stop them, or start those you keep manual'],
    ['Read requests, dumps, logs and captured mail', 'Delete them'],
    ['Send a path to a port of this computer', 'Send it elsewhere, or open a public link'],
]) ?>
<p>So a mistake can be undone, and nothing it does through Cipi sends your data off this computer. Every tool says whether it only reads, so your agent can ask you before the others.</p>
<?= callout('<p>The switch is a convenience and not a wall: an agent that can run commands on your computer can also run <code>cipi-local</code>. What it is allowed to run is decided in the agent.</p>') ?>
<?= guide('guide/ai-agents.md', 'All the tools:') ?>
<?php },
];
