<?php

return [
    'path' => '/docs/compare/',
    'title' => 'Cipi Desktop, Herd, Yerd, Lerd and Valet',
    'nav' => 'Compare',
    'seo_title' => 'Cipi Desktop vs Laravel Herd, Yerd, Lerd and Valet',
    'description' => 'An honest comparison of local PHP environments: Cipi Desktop, Laravel Herd, Yerd, Lerd and Laravel Valet. Where each one is the better choice, and where Cipi is.',
    'lead' => 'There are several good ways to run PHP on your computer, and one of them may suit you better than this. Here is where each one is strong.',
    'og' => ['title' => 'Which one {for you?}', 'kicker' => 'Docs · Start'],
    'body' => function () { ?>
<h2 id="table">Side by side</h2>
<div class="table-tight">
<?= table(['<span class="sr-only">What</span>', 'Cipi Desktop', 'Herd', 'Yerd', 'Lerd', 'Valet'], [
    ['<strong>Runs on</strong>', 'macOS, Linux', 'macOS, Windows', 'macOS, Linux', 'Linux, macOS, WSL2', 'macOS'],
    ['<strong>Price, source</strong>', 'Free, MIT', 'Free, with a paid Pro; closed', 'Free, MIT', 'Free, MIT', 'Free, MIT'],
    ['<strong>How it runs PHP</strong>', 'Native', 'Native', 'Native', 'In rootless Podman; native on macOS if you want', 'Native, from Homebrew'],
    ['<strong>PHP per site</strong>', '8.2–8.6, and 7.4–8.1 on request', '7.4 and later', '8.2–8.6, and 7.4–8.1 on request', 'Yes', 'What Homebrew has'],
    ['<strong>Databases, Redis, search</strong>', 'Included', 'In Pro', 'Included, with ClickHouse and Elasticsearch', 'Included, from a store', 'Yours to install'],
    ['<strong>Mail, dumps, queries</strong>', 'Included', 'In Pro', 'Included', 'Included, with a flame-graph profiler', '—'],
    ['<strong>A copy of the site per branch</strong>', '—', 'Workspaces', '—', 'Git worktrees', '—'],
    ['<strong>One file per project</strong>', '<code>.cipi.toml</code>', '<code>herd.yml</code>', '<code>.yerd.toml</code>', '<code>.lerd.yaml</code>', '<code>.valetrc</code>'],
    ['<strong>Passwords, SSH, database client, Git</strong>', 'Included', '—', '—', '—', '—'],
    ['<strong>Deploys to</strong>', 'Your own servers, with Cipi', 'Laravel Cloud, Forge', '—', '—', '—'],
]) ?>
</div>
<p>Read from the sites and the repositories of the five in December 2026. They all move quickly: check the one you are about to choose, and <a href="<?= REPO ?>/issues">tell us</a> what is out of date here.</p>

<h2 id="others">When to choose another</h2>
<h3 id="windows">You work on Windows, or on an Intel Mac</h3>
<p>Cipi does not run there. <a href="https://herd.laravel.com/">Herd</a> has a real Windows app; <a href="https://github.com/lerd-env/lerd">Lerd</a> works through WSL2.</p>
<h3 id="branches">You keep five branches open at once</h3>
<p>Herd’s workspaces and Lerd’s worktrees give each branch its own address and database by themselves. Cipi serves a second worktree like any other folder, but you link it, and you make its database.</p>
<h3 id="containers">You want what you run to be in containers</h3>
<p>Lerd does it well, without Docker and without root. Cipi runs everything as normal programs of your account: faster to start and simpler to look into, with less of a wall around it.</p>
<h3 id="yerd">You want the local environment, and nothing else</h3>
<p>Then look at <a href="https://github.com/forjedio/yerd">Yerd</a>. Cipi Desktop is based on it, and the part that serves your sites is much the same. Yerd stays on that one thing and speaks six languages; Cipi is in English.</p>
<h3 id="minimal">You want as little as possible</h3>
<p><a href="https://laravel.com/docs/valet">Valet</a> is a few megabytes and a command, on a Mac where you already look after Homebrew.</p>

<h2 id="cipi">When to choose this one</h2>
<ul>
  <li><strong>You are tired of ten apps.</strong> The code of a project, its database, its server, its API, its board and the passwords of the client are in the window where the project runs.</li>
  <li><strong>You move between a Mac and Linux</strong>, or your team does: the same app and the same file on both.</li>
  <li><strong>You want everything without a licence.</strong> Databases, mail, request insights, Xdebug: all of it is in the app, and there is no paid version.</li>
  <li><strong>You work with an assistant.</strong> Claude Code, Codex or Cursor sit beside the code, read the brief and the docs of the project, and can look at the site they are changing.</li>
  <li><strong>You deploy to servers of your own.</strong> With <a href="https://cipi.sh/">Cipi</a> on them, a project knows which app runs it, and how far behind it is; and the online database comes here without the people in it.</li>
</ul>

<h2 id="credit">Where it comes from</h2>
<p>The local environment is based on Yerd by Forjed, under the MIT licence, and Cipi downloads the builds of PHP and of the databases that Forjed publishes. What is added here is the rest of the window: the editor and the assistant, the brief, the board and the docs, security, SSH, databases, the API client, passwords, Git, images, the toolbox and the servers. Thank you to everybody who works on it.</p>
<p>Laravel, Herd and Valet belong to their owners. Cipi Desktop has no tie with them, nor with Lerd.</p>
<p>Decided? <a href="/docs/coming-from/">Bring your sites</a>. The other tool stays as it is.</p>
<?php },
];
