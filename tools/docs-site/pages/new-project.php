<?php

return [
    'path' => '/docs/new-project/',
    'title' => 'New project',
    'description' => 'Create a Laravel, Symfony, WordPress, CakePHP, CodeIgniter or Slim project in Cipi Desktop, with its tools, its database and its .test address. Laravel in PHP, Rust or Go.',
    'lead' => 'Choose what it starts from and give it a name. Cipi runs the framework’s own installer, brings what is missing, and the site is in the browser.',
    'og' => ['title' => 'From nothing {to a site}', 'kicker' => 'Docs · Sites'],
    'body' => function () { ?>
<?= film('new') ?>
<h2 id="starters">What you can start from</h2>
<?= table(['Starter', 'What happens'], [
    ['<strong>Laravel</strong>', 'The Laravel installer, with your starter kit, tests, database and Node release'],
    ['<strong>Laravel, in Rust or Go</strong>', 'The official Laravel CLI; Cipi starts the server of the application when you open the site'],
    ['<strong>Symfony</strong>', 'A web app, an API or the skeleton alone, with its database and a <code>.env.local</code> for this computer'],
    ['<strong>WordPress</strong>', 'Downloaded, configured and installed, with its database and an administrator'],
    ['<strong>CakePHP</strong>, <strong>CodeIgniter</strong>, <strong>Slim</strong>', 'The Composer template of the framework'],
]) ?>
<p>The second step shows the options of what you picked, and the command they add up to. If a tool is missing, Composer or Node or Rust, it is listed there with a button that installs it.</p>

<h2 id="laravel">Laravel</h2>
<p>The options are those of <code>laravel new</code>: no kit, React, Vue, Svelte, Livewire or one of the community; authentication or none; Pest or PHPUnit; SQLite, MySQL, MariaDB, PostgreSQL or SQL Server; npm, Bun or pnpm; Git and Boost. It needs PHP 8.3 or newer.</p>

<h2 id="rust-go">Laravel in Rust, Laravel in Go</h2>
<p>These applications have a server of their own, so there is no PHP to choose. Cipi gives them the same <code>.test</code> address, certificate, domains and links, forwards the requests, and builds and starts the application on the first visit. Rust needs 1.99, Go 1.27: the app installs both.</p>
<?= code("cipi-local laravel-rust --help\ncipi-local laravel-go --help") ?>

<h2 id="symfony">Symfony</h2>
<p>Say what it is: a web app with Twig, Doctrine, forms, login and mail; an API with API Platform; or the skeleton alone. Take the newest version, or 7.4 with its long-term support, and SQLite, PostgreSQL, MySQL or MariaDB. Cipi creates the database and writes its address, the one of the site and its mail catcher in <code>.env.local</code>, which Git does not see. It needs PHP 8.2 or newer, and not the Symfony CLI.</p>

<h2 id="wordpress">WordPress</h2>
<p>Give the site a title and the administrator a name; choose MySQL or MariaDB, a version and a language. Cipi creates the database, starting the service if it has to, and leaves you signed in.</p>

<h2 id="meanwhile">Meanwhile</h2>
<p>Close the window if you like. The work goes on, the sidebar shows it, and a notice tells you how it ended. When it is done, the <a href="/docs/project-file/">project file</a> writes down how the site is set up, for whoever clones it next.</p>
<?= guide('guide/sites.md', 'The whole guide:') ?>
<?php },
];
