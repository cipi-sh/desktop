<?php

return [
    'path' => '/docs/database-client/',
    'title' => 'The database client',
    'nav' => 'Databases',
    'description' => 'Browse and edit MySQL, MariaDB, PostgreSQL, SQLite and Redis from Cipi Desktop, on your computer or behind SSH, with changes reviewed as SQL before they run.',
    'lead' => 'The databases of your projects are there, already connected. So are those of your servers, through SSH, with care where it says production.',
    'og' => ['title' => 'Look inside. {Change with care.}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= film('database') ?>
<h2 id="connect">Connect</h2>
<p>The <a href="/docs/services/">services of this computer</a> are at the top of the list: click and you are in. For another one, <strong>New connection</strong>, and paste an address or the <code>.env</code> of a Laravel project. <strong>Test</strong> goes step by step, so you see which one fails.</p>
<p>MySQL, MariaDB, PostgreSQL, SQLite, Redis and Valkey. A database that only its server can reach goes through one of your <a href="/docs/ssh/">SSH connections</a>.</p>

<p>The database of a site is also a tab of its page: <strong>Database</strong> reads the settings of the project and opens the one they name, with everything that is here.</p>

<h2 id="diagram">See how it is made</h2>
<?= shot('diagram', 'The diagram of a database: the tables with their columns, and a line for each foreign key') ?>
<p><strong>Diagram</strong> draws the tables, their columns and what ties them. Move it, zoom, search, follow the ties of a table, choose which ones to show. Export it as PNG, SVG, PDF, Mermaid or DBML, or print it on as many sheets as it takes.</p>

<h2 id="data">Look, and change</h2>
<p>Sort, filter, follow a foreign key, open a long text or a JSON in full. Double-click a cell to change it. <strong>Nothing is saved until you review it</strong>: Cipi shows the SQL, and runs all of it or none.</p>
<p>Mark a connection as <strong>Production</strong> and every change asks first, saying where it is about to happen. Mark it <strong>Read-only</strong> and nothing can change.</p>

<h2 id="sql">Write SQL</h2>
<p>With the names of your tables completed. <kbd>⌘</kbd> <kbd>↵</kbd> runs the statement you are on (<kbd>Ctrl</kbd> on Linux), <strong>Explain</strong> says how the server would do it, <strong>Stop</strong> stops it there too. A <code>DELETE</code> without a <code>WHERE</code> asks if you mean it.</p>

<h2 id="move">In and out</h2>
<p>Export a table or a result as CSV, JSON or SQL, or the whole database. Import a dump, after reading what it would drop. Copy tables from one connection to another.</p>
<p>For the database of a site that is online, without the personal data of who is in it, see <a href="/docs/online/#database">bring the online database here</a>.</p>
<?= guide('guide/databases.md', 'The whole guide:') ?>
<?php },
];
