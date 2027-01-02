<?php

return [
    'path' => '/docs/insights/',
    'title' => 'Insights',
    'description' => 'Time every request of a local PHP site and find N+1, duplicate and slow queries, with nothing to add to the project. Dumps, jobs, logs and mail as they happen.',
    'lead' => 'How long a page takes, where the time goes, and which line to change. Cipi watches from outside: there is nothing to add to the project.',
    'og' => ['title' => 'It found {the N+1}', 'kicker' => 'Docs · See what happens'],
    'body' => function () { ?>
<?= film('slow') ?>
<h2 id="record">It is already recording</h2>
<ol>
  <li>Use a site as you normally would.</li>
  <li>Open <strong>Observability</strong> › <strong>Requests</strong>, and choose the site.</li>
</ol>
<p>No package, no provider, no line in your code. Every PHP site is recorded from the start, for less than a millisecond of each request: pause one, or turn it off for all. What is recorded stays on your computer for 24 hours, then it is deleted. What happens across all the sites, with their errors, logs and queues, is in <a href="/docs/observability/">Observability</a>.</p>
<p>The timing works for any PHP project. Queries are seen as they pass through <code>PDO</code>, so any framework is fine; routes, jobs, views and cache need Laravel.</p>

<h2 id="overview">The overview</h2>
<?= shot('insights', 'The overview of a site: median and slowest responses, failures, queries for each request, and where the time goes') ?>
<p>The middle request and the slow ones, what failed, how many queries a request makes, and how the time divides between PHP, the database, calls to others and the wait for a free worker. The first request after a pause pays for starting PHP: it is set aside, so it does not spoil the numbers.</p>

<h2 id="issues">What it flags</h2>
<?= table(['', 'When'], [
    ['<strong>N+1</strong>', 'The same query from the same line, five times or more in one request, with other values'],
    ['<strong>Duplicate</strong>', 'Exactly the same query, twice'],
    ['<strong>Slow query</strong>', 'More than 100 ms'],
    ['<strong>Large read</strong>', 'A thousand rows or more, without a <code>LIMIT</code>'],
    ['<strong>Too many queries</strong>', 'More than 50 in one request'],
]) ?>
<p>You can change every number. Each one says the file and the line: click to open it in your editor, or <strong>Copy AI prompt</strong> to hand it over with all it takes to fix it. Dismiss the ones you have decided to live with.</p>

<h2 id="request">Inside a request</h2>
<?= shot('insights-requests', 'One request, step by step: 52 queries, 48 of them the same, a call to a payment API and a log line') ?>
<p>Everything that happened, in order and in time: middleware, controller, queries with their values, cache, logs, calls to other services, jobs sent to the queue.</p>

<h2 id="live">dump(), without spoiling the page</h2>
<p>The <strong>Live feed</strong> shows the <code>dump()</code> and <code>dd()</code> of your code beside the queries that ran around them, in a window of its own if you want it next to the editor (<kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>D</kbd>, or <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>D</kbd>). Your page and your JSON stay clean.</p>
<?= callout('<p>On PHP 7.4, 8.0 and 8.1 Insights times the requests, and does not see queries or dumps.</p>') ?>
<?= guide('guide/laravel-dumps.md', 'The whole guide:') ?>
<?php },
];
