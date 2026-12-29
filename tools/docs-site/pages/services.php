<?php

return [
    'path' => '/docs/services/',
    'title' => 'Databases and services',
    'nav' => 'Services',
    'description' => 'MySQL, MariaDB, PostgreSQL, Redis, MongoDB, Meilisearch, S3 storage and Laravel Reverb on your computer without Docker, with backups and snapshots.',
    'lead' => 'What your projects lean on, one click each, running as normal programs of your computer. No Docker to feed.',
    'og' => ['title' => 'MySQL, Redis, S3. {No Docker.}', 'kicker' => 'Docs · Behind them'],
    'body' => function () { ?>
<?= clips(['services']) ?>
<h2 id="which">Which ones</h2>
<?= table(['Service', 'Name in the terminal', 'Port'], [
    ['MySQL', '<code>mysql</code>', '3306'],
    ['MariaDB', '<code>mariadb</code>', '3306'],
    ['PostgreSQL, also with PostGIS', '<code>postgres</code>', '5432'],
    ['Redis (it is <a href="https://valkey.io/">Valkey</a>, and your client does not notice)', '<code>redis</code>', '6379'],
    ['MongoDB', '<code>mongodb</code>', '27017'],
    ['Meilisearch', '<code>meilisearch</code>', '7700'],
    ['S3 storage', '<code>versitygw</code>', '7070'],
    ['Laravel Reverb, one for each site', '<code>reverb</code>', 'the next free one'],
]) ?>
<p>MySQL and MariaDB want the same port: change it for one of the two if you need both.</p>
<?= term([
    ['c' => 'cipi-local service install mysql 8.4'],
    ['bar' => 'mysql 8.4', 'ms' => 1500],
    ['o' => [['ok', 'ok']]],
    ['c' => 'cipi-local db create mysql invoices'],
    ['o' => [['ok', 'ok']], 'd' => 300],
    ['c' => 'cipi-local db list mysql'],
    ['o' => 'invoices', 'd' => 300],
], ['title' => 'A database']) ?>
<p>They answer on <code>127.0.0.1</code> only, so nobody on your network sees them, and the databases ask for no password: <code>root</code>, or <code>postgres</code>, and an empty one. That is right for a laptop and for nothing else.</p>

<h2 id="env">The lines for the .env</h2>
<p>Click a service, pick a database, <strong>Copy for .env</strong>. For Laravel the block is complete.</p>

<h2 id="databases">Copies, imports, snapshots</h2>
<?= code("cipi-local db backup mysql shop shop.sql.gz\ncipi-local db import mysql shop dump-from-a-colleague.sql\ncipi-local db snapshot create mysql shop before-upgrade\ncipi-local db snapshot list mysql shop") ?>
<p>A <strong>snapshot</strong> is a copy that stays in Cipi: take one before a migration you are not sure of, and go back in seconds. Restoring takes one of the present state first, so you can change your mind.</p>
<p><strong>Browse data</strong> opens the database in Cipi’s own <a href="/docs/database-client/">client</a>. <code>mysql</code>, <code>psql</code>, <code>mongosh</code> and the others are in your terminal, and already know where to connect.</p>

<h2 id="s3">S3 storage</h2>
<p>For the code that uploads to a bucket. Each bucket is a folder of your disk, and the keys are made for you:</p>
<?= code("cipi-local s3 create-bucket user-uploads\ncipi-local s3 creds --show-secret") ?>
<p>In Laravel add <code>AWS_ENDPOINT=http://127.0.0.1:7070</code> and <code>AWS_USE_PATH_STYLE_ENDPOINT=true</code>; the app has the whole block to copy.</p>

<h2 id="reverb">Laravel Reverb</h2>
<p><strong>Add service</strong> › <strong>Reverb</strong>, then the site. Cipi runs it, and answers <code>wss://shop.test/app</code> with it, on the certificate of the site. The lines for the server and for Echo are side by side, ready to copy.</p>

<h2 id="versions">Versions and settings</h2>
<p>Change the version of a service and its data stays; a new major of PostgreSQL starts empty, with the old data kept beside it. Your own settings survive an update:</p>
<?= code("cipi-local service set mysql max_allowed_packet 256M\ncipi-local service restart mysql") ?>
<?= guide('guide/services.md', 'Every service, every setting:') ?>
<?php },
];
