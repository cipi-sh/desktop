<?php

return [
    'path' => '/docs/online/',
    'title' => 'What is online, and its database',
    'nav' => 'Online',
    'description' => 'Compare a local project with its server in Cipi Desktop, deploy it, and bring the online database to your computer with the personal data made up.',
    'lead' => 'Is it deployed? What is missing there? And can I have that database here, without the people in it? One page answers, for each site.',
    'og' => ['title' => 'The real database, {without the people}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('online') ?>
<h2 id="where">Where the code is</h2>
<p>Here, on the remote and on the server, with the commits that are missing in each place, and <strong>the one thing to do next</strong>, with its button: commit, push, pull or deploy. Under it, what differs: the version of PHP, and the names of the settings that are in one place only. Their values are not shown.</p>
<p>For a site that is not online yet there are the steps to get there, one after the other. This part is for <a href="/docs/servers/">servers with Cipi</a>; the app is recognised by its repository.</p>

<h2 id="database">Bring the online database here</h2>
<p>It makes a copy through SSH. Nothing changes online.</p>
<?= shot('online-database', 'Bringing the online database here: the columns that are changed on the way, table by table') ?>
<ul>
  <li><strong>Without the people in it</strong>: names, emails, phone numbers, addresses and keys become others of the same shape, before they reach this computer. The same value always becomes the same one, so the relations still hold. You see which columns change, and can correct the choice.</li>
  <li><strong>As it is</strong>, when you need the real data. Delete it when you are done.</li>
</ul>
<p>What was here is saved first. Then the site is pointed to the copy, and a WordPress gets its local address back.</p>
<p>It takes an <a href="/docs/ssh/">SSH connection</a> to the server and the password of the database. Cipi finds them when the API token of the server may read the settings of the app; otherwise you choose a connection.</p>
<?= guide('guide/site-page.md', 'The whole guide:') ?>
<?php },
];
