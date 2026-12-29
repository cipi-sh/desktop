<?php

$faq = [
    ['Do I need a Cipi server?', 'No. Cipi Desktop is a local environment on its own: no server, no account, nothing to sign in to. If you have servers with <a href="https://cipi.sh/">Cipi</a>, the same app <a href="/docs/servers/">runs them too</a>.'],
    ['Is it free?', 'Yes, all of it: databases, mail, request insights, sharing, the vault. It is open source under the MIT licence and there is no paid version.'],
    ['Does it use Docker?', 'No. PHP, Node and the databases run as normal programs of your account, on your own files. Nothing to synchronise, and no virtual machine that eats your memory. See <a href="/docs/how-it-works/">how it works</a>.'],
    ['I use Herd, or Valet. Do I have to start again?', 'No. Cipi reads your sites from <a href="/docs/coming-from/">Herd, Valet, Lerd, Flock or EnvKit</a>, shows you what it would do, and leaves the other tool as it is.'],
    ['Is it only for Laravel?', 'No. Any PHP project works, and Cipi finds the web root of Laravel, Symfony, WordPress, Drupal, CakePHP, CodeIgniter, Magento and others by itself. Anything that listens on a port, a Node application for example, can have a <a href="/docs/proxies/">name and a certificate</a> too.'],
    ['Why does it ask for my password?', 'Once, for three things only the system can do: trust the certificates of your sites, send <code>.test</code> names to Cipi, and answer on ports 80 and 443. The service itself never runs as root. You can also say no, and <a href="/docs/how-it-works/#no-root">work without</a>.'],
    ['Windows? Intel Macs?', 'Not supported. Cipi Desktop runs on macOS 13 or later with Apple silicon, and on Linux. The <a href="/docs/compare/#windows">comparison</a> says what to use instead.'],
    ['How does it differ from Yerd?', 'The part that serves your sites is based on <a href="https://github.com/forjedio/yerd">Yerd</a> by Forjed, and we thank them for it. Around it Cipi adds the vault, SSH, a database client, Git, the toolbox and the servers. If you want only the local environment, <a href="/docs/compare/#yerd">Yerd is a good choice</a>.'],
];

return [
    'path' => '/',
    'title' => 'Cipi Desktop: local PHP development on .test',
    'seo_title' => 'Cipi Desktop: local PHP environment for macOS and Linux',
    'description' => 'Your PHP projects on .test with HTTPS, a PHP and a Node version for each, databases, mail capture and N+1 detection. Without Docker. Free, open source, for macOS and Linux.',
    'layout' => 'home',
    'og' => ['title' => 'Every project {on its own .test}', 'kicker' => 'Local PHP development'],
    'faq' => $faq,
    'body' => function () use ($faq) { ?>

<section class="hero">
  <div class="wrap hero-in">
    <div>
    <a class="pill" href="<?= REPO ?>/blob/main/CHANGELOG.md"><b>v<?= e(VERSION) ?></b><span>On Linux too, and with everything a local site needs</span><?= icon('arrow') ?></a>
    <h1>Every project,<span class="line2"><span class="mark draw">on its own .test</span></span></h1>
    <p class="lede">Cipi Desktop serves the PHP projects on your computer: <strong>HTTPS the browser trusts</strong>, the PHP and the Node each one needs, the databases behind them, the mail they send, and <strong>the query that slows them down</strong>. Without Docker, and without a web server to configure.</p>
    <div class="hero-cta">
      <a class="btn btn-primary" href="<?= REPO ?>/releases/latest">Download <?= icon('arrow') ?></a>
      <a class="btn btn-ghost" href="#tour"><?= icon('play') ?> Watch it work</a>
    </div>
    <p class="tagline">macOS on Apple silicon · Ubuntu, Debian, Fedora, Arch · <strong>free and open source</strong></p>
    </div>
    <svg class="hero-mark" viewBox="0 0 64 64" aria-hidden="true">
      <path class="cell" d="M2 2h28v28H2zM2 34h28v28H2zM34 34h28v28H34z"/>
      <path fill="#84cc16" d="M34 2h28v28H34z"/><path fill="#14201a" d="M38 6h20v14h-8v3h4v3H42v-3h4v-3h-8z"/>
      <?php foreach ([[2, 2, 'shop.test', 'PHP 8.4'], [2, 34, 'legacy.test', 'PHP 7.4'], [34, 34, 'blog.test', 'PHP 8.5']] as [$x, $y, $n, $v]): ?>
        <path class="cell-dot" d="M<?= $x + 3 ?> <?= $y + 3 ?>h2v2h-2z"/><text class="cell-text" x="<?= $x + 3 ?>" y="<?= $y + 21.4 ?>"><?= $n ?></text><text class="cell-sub" x="<?= $x + 3 ?>" y="<?= $y + 25 ?>"><?= $v ?></text>
      <?php endforeach ?>
    </svg>
  </div>

  <div class="wrap">
    <div class="showcase reveal">
      <?= str_replace('<div class="clips" data-clips>', '<div class="clips" data-clips id="tour">', clips()) ?>
    </div>
    <div class="agents">
      Finds its way around
      <ul><li>Laravel</li><li>Symfony</li><li>WordPress</li><li>Statamic</li><li>Drupal</li><li>CodeIgniter</li><li>CakePHP</li><li>Slim</li><li>Magento</li></ul>
    </div>
  </div>
</section>

<section class="section section-alt" id="why">
  <div class="wrap">
    <div class="section-head reveal">
      <span class="eyebrow">Why</span>
      <h2>Monday morning,<br>minus the set-up</h2>
      <p>A project should open when you type its name. Usually there is a morning in between: a version, a port, a certificate, a container that will not start.</p>
    </div>
    <div class="trio">
      <div class="card reveal">
        <div class="was">“this one still needs PHP 7.4”</div>
        <h3>Give it 7.4</h3>
        <p>And 8.5 to the one beside it. They run at the same time, each with its own Node, and <code>php</code> in the terminal is the one of the folder you are in.</p>
      </div>
      <div class="card reveal">
        <div class="was">“your connection is not private”</div>
        <h3>It is, now</h3>
        <p>A switch, and the padlock is there. Passkeys, secure cookies and webhooks behave as they will in production.</p>
      </div>
      <div class="card reveal">
        <div class="was">“port 3306 is already in use”</div>
        <h3>Ask Doctor who has it</h3>
        <p>It checks ports, names, certificates and PHP, and gives you the command that fixes each one.</p>
      </div>
      <div class="card reveal">
        <div class="was">“I mailed four thousand customers”</div>
        <h3>You did not</h3>
        <p>What your projects send is caught here, and you read it as they would have. It never leaves the computer.</p>
      </div>
      <div class="card reveal">
        <div class="was">“it is slow, but only sometimes”</div>
        <h3>Forty-eight times the same query</h3>
        <p>Every request is timed, and the N+1 comes with its file and its line. Nothing to add to the project.</p>
      </div>
      <div class="card reveal">
        <div class="was">“how do I run this locally?”</div>
        <h3>One command</h3>
        <p>The set-up is a file in the repository. Whoever clones it types <code>cipi-local init</code> and has your site.</p>
      </div>
    </div>
  </div>
</section>

<section class="section" id="start">
  <div class="wrap">
    <div class="section-head reveal">
      <span class="eyebrow">How it works</span>
      <h2>Your folder, and an address</h2>
      <p>You keep working on your own files, with your own editor. Cipi answers when the browser asks for <code>shop.test</code>.</p>
    </div>
    <div class="feature">
      <div class="feature-text reveal">
        <?= term([
            ['c' => 'cipi-local park ~/Sites'],
            ['o' => [['ok', 'ok']], 'd' => 300],
            ['c' => 'cipi-local use shop 8.4'],
            ['o' => [['ok', 'ok']], 'd' => 300],
            ['c' => 'cipi-local secure shop'],
            ['o' => [['ok', 'ok']], 'd' => 300],
            ['c' => 'cipi-local db create mysql shop'],
            ['o' => [['ok', 'ok']], 'd' => 300],
            ['c' => 'curl -sI https://shop.test | head -1'],
            ['o' => 'HTTP/2 200', 'd' => 600],
        ], ['title' => 'The same, typed']) ?>
      </div>
      <div class="feature-media reveal">
        <div class="flow" aria-label="What happens underneath">
          <div class="flow-label">The browser asks for shop.test</div>
          <div class="flow-row"><code>.test name</code><span class="flow-step"><span class="flow-arrow" aria-hidden="true"></span><code>certificate</code></span><span class="flow-step"><span class="flow-arrow" aria-hidden="true"></span><code class="cmd-primary">cipid</code></span></div>
          <p class="flow-note">One service, written in Rust, that runs as you and never as root. It is the web server, the names and the certificates.</p>
          <div class="flow-label">It hands the request on</div>
          <div class="flow-row"><code>PHP 8.4</code><code>PHP 7.4</code><code>Vite</code><code>localhost:3000</code></div>
          <p class="flow-note">Each site to its own version, or to whatever listens on a port.</p>
          <div class="flow-label">Behind the project</div>
          <div class="flow-row"><code>MySQL</code><code>PostgreSQL</code><code>Redis</code><code>S3</code><code>mail</code></div>
          <p class="flow-note">Normal programs of your computer, that answer to this computer only.</p>
        </div>
        <p style="margin-top:22px"><a class="more" href="/docs/how-it-works/">Piece by piece <?= icon('arrow') ?></a></p>
      </div>
    </div>
    <div class="steps">
      <div class="step reveal"><h3>Install</h3><p>The app, and with one click the service, the newest PHP and the terminal commands.</p></div>
      <div class="step reveal"><h3>Choose your folder</h3><p>Every project in it becomes a site. Nothing is moved, nothing is changed.</p></div>
      <div class="step reveal"><h3>Type your password, once</h3><p>For the certificates, the names and the ports. Or skip it, and work without.</p></div>
      <div class="step reveal"><h3>Open shop.test</h3><p>There it is. Add a folder tomorrow, and its site is there too.</p></div>
    </div>
  </div>
</section>

<section class="section section-alt" id="sites">
  <div class="wrap">
    <div class="feature">
      <div class="feature-text reveal">
        <span class="eyebrow">01 · Sites</span>
        <h2>The one from 2019 and the one from this morning</h2>
        <p>Each site has its PHP, its Node, its domains and its certificate. Cipi looks at the project and serves the right directory, so a Laravel application and a WordPress stand side by side without a line of configuration.</p>
        <ul class="ticks">
          <li><strong>PHP 8.2 to 8.5</strong> together, and 7.4 to 8.1 if you ask for them</li>
          <li><strong>Node</strong> from the <code>.nvmrc</code>, without nvm</li>
          <li>Subdomains, wildcards, headers and routes, without nginx</li>
          <li>New sites from Laravel, WordPress, Slim, CodeIgniter or CakePHP; Laravel in Rust and Go too</li>
        </ul>
        <a class="more" href="/docs/sites/">Sites <?= icon('arrow') ?></a>
      </div>
      <div class="feature-media reveal">
        <div class="shot-stack">
          <?= shot('sites', 'The Sites page: ten projects, each with its address, its PHP and Node, its framework and HTTPS', ['bare' => true]) ?>
          <?= shot('php', 'PHP 8.4: settings, extra extensions and the Xdebug switch', ['bare' => true]) ?>
        </div>
      </div>
    </div>

    <div class="feature flip">
      <div class="feature-text reveal">
        <span class="eyebrow">02 · Services</span>
        <h2>The database, without the container</h2>
        <p>Pick a service and a version, and it is running. The lines of the <code>.env</code> are ready to paste, with the database in them.</p>
        <ul class="ticks">
          <li><strong>MySQL, MariaDB, PostgreSQL</strong>, MongoDB, Redis, Meilisearch</li>
          <li><strong>S3 storage</strong> and <strong>Laravel Reverb</strong>, on the certificate of the site</li>
          <li>Snapshots, for the migration you do not trust</li>
          <li>Vite, Horizon and the queue <strong>start with the site</strong> and stop when you leave it</li>
        </ul>
        <a class="more" href="/docs/services/">Services <?= icon('arrow') ?></a>
      </div>
      <div class="feature-media reveal">
        <?= shot('services', 'MySQL in Cipi: its databases, and the lines of the .env for the one you pick', ['bare' => true]) ?>
      </div>
    </div>
  </div>
</section>

<section class="section" id="insights">
  <div class="wrap">
    <div class="feature">
      <div class="feature-text reveal">
        <span class="eyebrow">03 · Insights</span>
        <h2>It finds the N+1 before your customers do</h2>
        <p>Add a site to Insights and use it. Cipi times every request, sees every query, and points at the line. No package to install, and none to forget in production.</p>
        <ul class="ticks">
          <li><strong>N+1</strong>, repeated, slow and enormous queries</li>
          <li>Where the time goes: PHP, database, calls to others, waiting</li>
          <li><code>dump()</code> in a window of its own, so the page stays whole</li>
          <li>Xdebug with a switch, coverage with a command</li>
          <li>A prompt to copy, for the agent that writes with you</li>
        </ul>
        <a class="more" href="/docs/insights/">Insights <?= icon('arrow') ?></a>
      </div>
      <div class="feature-media reveal">
        <div class="shot-stack">
          <?= shot('insights-requests', 'One request step by step: 52 queries, 48 of them the same', ['bare' => true]) ?>
          <?= shot('insights-issues', 'The issues of a site: an N+1, a duplicate, a slow query, a large read', ['bare' => true]) ?>
        </div>
      </div>
    </div>

    <div class="feature flip">
      <div class="feature-text reveal">
        <span class="eyebrow">04 · The project file</span>
        <h2>“Works on my machine” becomes a file</h2>
        <p>Write the set-up once and commit it with the code. PHP, Node, HTTPS, domains, services and the commands that run beside it: applied with one command, on a Mac or on Linux.</p>
        <ul class="ticks">
          <li>It adds and updates, and never removes what is yours</li>
          <li>Shows every command it would run, and asks first</li>
          <li>Change the site in the app, and the file follows</li>
          <li>Reads the files of Herd, Valet, Lerd, Flock and EnvKit</li>
        </ul>
        <a class="more" href="/docs/project-file/">The project file <?= icon('arrow') ?></a>
      </div>
      <div class="feature-media reveal">
        <?= code(<<<'TXT'
name = "invoices"
php = "8.4"
secure = true
node = "24"
domains = ["api.invoices"]

[services]
mysql = "8.4"
redis = "*"

[[processes]]
name = "vite"
command = "npm run dev"
ready = { file = "public/hot" }
TXT, 'toml') ?>
        <?= term([
            ['c' => 'cipi-local init'],
            ['o' => [['applied:', 'ok'], ' linked invoices'], 'd' => 500],
            ['o' => [['applied:', 'ok'], ' PHP 8.4'], 'd' => 200],
            ['o' => [['applied:', 'ok'], ' HTTPS on'], 'd' => 200],
            ['o' => [['applied:', 'ok'], ' domain api.invoices.test'], 'd' => 200],
            ['o' => [['installed:', 'ok'], ' mysql 8.4.13.1'], 'd' => 900],
            ['o' => [['installed:', 'ok'], ' redis 9.2.2'], 'd' => 500],
        ], ['title' => 'A colleague’s first day', 'prompt' => '~/Code/invoices $']) ?>
      </div>
    </div>
  </div>
</section>

<section class="section section-alt" id="show">
  <div class="wrap">
    <div class="feature">
      <div class="feature-text reveal">
        <span class="eyebrow">05 · Show it</span>
        <h2>To a client, to Stripe, to your phone</h2>
        <p>Give a site a public address for as long as a call lasts, or scan a code and hold it in your hand. Both are off until you turn them on.</p>
        <ul class="ticks">
          <li><strong>Cloudflare</strong> without an account, or on your own domain</li>
          <li><strong>ngrok</strong> and <strong>zrok</strong>, with their fixed addresses</li>
          <li>A password for the ones that are not for everybody</li>
          <li>Phones and other computers on your network, by scanning a code</li>
        </ul>
        <a class="more" href="/docs/sharing/">Share a site <?= icon('arrow') ?></a>
      </div>
      <div class="feature-media reveal">
        <div class="shot-stack">
          <?= shot('share', 'The Share page: public links over Cloudflare, ngrok and zrok, some with a password', ['bare' => true]) ?>
          <?= shot('lan', 'The LAN page, with a code to scan for each open site', ['bare' => true]) ?>
        </div>
      </div>
    </div>
  </div>
</section>

<section class="section" id="day">
  <div class="wrap">
    <div class="section-head reveal">
      <span class="eyebrow">06 · The rest of your day</span>
      <h2>And the ten apps you keep open beside it</h2>
      <p>The password of the client, the terminal of their server, their database, their repository. They are in the same window, and you can ignore every one of them.</p>
    </div>
    <?php
    $tour = [
        ['vault', 'Vault', 'Passwords, tokens and one-time codes by project, in one encrypted file on your disk. It reads 1Password, Bitwarden and the others.'],
        ['terminal', 'SSH', 'Tabs and split panes, files over SFTP beside them, keys from the vault or from your agent.'],
        ['database', 'Database client', 'Local databases already connected, remote ones through SSH. Changes are reviewed as SQL before they run.'],
        ['git', 'Git', 'What each repository is waiting for: changes, commits to push, conflicts. It stops you before you commit a secret.'],
        ['toolbox', 'Toolbox', 'JWT, cron, regular expressions, DNS, certificates. What you type stays on your computer.'],
        ['site-check', 'Site check', 'Security, speed, search and accessibility of a page, on .test too, before anybody else sees it.'],
        ['suite', 'Suite', 'Larapilot, Checkpoint and the other packages of the family, added to a site with a click.'],
        ['server', 'Servers', 'If you deploy with Cipi: applications, releases and logs, from the window where you wrote them.'],
        ['palette', 'Jump to…', 'One key for everything: a site, a tool, a password, a command.'],
    ];
    ?>
    <div class="tour-tabs" role="tablist" aria-label="The rest of the app" data-tabs>
      <?php foreach ($tour as $i => [$n, $label]): ?><button type="button" role="tab" id="tab-<?= $n ?>" aria-controls="panel-<?= $n ?>" aria-selected="<?= $i === 0 ? 'true' : 'false' ?>" tabindex="<?= $i === 0 ? '0' : '-1' ?>"><?= e($label) ?></button><?php endforeach ?>
    </div>
    <?php foreach ($tour as $i => [$n, $label, $text]): ?>
      <div class="tour-panel" role="tabpanel" id="panel-<?= $n ?>" aria-labelledby="tab-<?= $n ?>"<?= $i === 0 ? '' : ' hidden' ?>>
        <?= shot($n, 'Cipi Desktop: '.$label, ['bare' => true, 'sizes' => '(max-width: 1200px) 100vw, 1150px']) ?>
        <p><?= e($text) ?></p>
      </div>
    <?php endforeach ?>
  </div>
</section>

<section class="section section-alt" id="agents">
  <div class="wrap">
    <div class="feature">
      <div class="feature-text reveal">
        <span class="eyebrow">07 · Terminal and agents</span>
        <h2>What you can click, you can type</h2>
        <p><code>cipi-local</code> does what the app does, with JSON for your scripts. And your AI agent can use it through MCP: create the site, read the mail it sent, find the slow query.</p>
        <ul class="ticks">
          <li>Off until you turn it on</li>
          <li>No tool deletes anything, or opens a link to the outside</li>
          <li>Claude Code, Cursor, VS Code and whoever speaks MCP</li>
          <li>The same environment without a window, for a box in a cupboard</li>
        </ul>
        <a class="more" href="/docs/ai-agents/">AI agents <?= icon('arrow') ?></a>
      </div>
      <div class="feature-media reveal">
        <?= code('claude mcp add --scope user cipi-local -- cipi-local mcp', 'bash', 'Claude Code') ?>
        <?= code(<<<'TXT'
“Make a Laravel site called crm, with a MySQL database.”
“Open the orders page and tell me why it is slow.”
“Send the password reset, and check the mail.”
“Take a snapshot, then try the migration.”
TXT, 'text', 'Then ask') ?>
      </div>
    </div>
  </div>
</section>

<section class="section" id="yours">
  <div class="wrap">
    <div class="secure">
      <div class="feature-text reveal">
        <span class="eyebrow">Yours</span>
        <h2>No account. No telemetry. No cloud of ours.</h2>
        <p>Projects, databases, mail, passwords: files on your disk, and nobody hears how you use them. What the app downloads is signed, and checked before it runs.</p>
        <a class="more" href="/docs/privacy/">What leaves your computer, and when <?= icon('arrow') ?></a>
      </div>
      <div class="connectors reveal">
        <?php foreach ([
            ['shield', 'Never root', 'One small helper asks for your password, and ends', '/docs/how-it-works/#privileges'],
            ['lock', 'Closed to the network', 'Databases and mail answer to this computer only', '/docs/privacy/#network'],
            ['fingerprint', 'Without admin rights', 'It works on a company laptop too', '/docs/how-it-works/#no-root'],
            ['refresh', 'Clean to remove', 'One command takes back what it set', '/docs/install/#uninstall'],
            ['swap', 'Easy to try', 'It reads your sites from Herd or Valet, and leaves them there', '/docs/coming-from/'],
            ['code', 'Open source, MIT', 'All in one repository, no paid version', REPO],
        ] as [$i, $n, $t, $href]): ?>
          <a class="connector" href="<?= $href ?>"><?= icon($i) ?><span><b><?= e($n) ?></b><span><?= e($t) ?></span></span></a>
        <?php endforeach ?>
      </div>
    </div>
  </div>
</section>

<section class="section-tight">
  <div class="wrap">
    <div class="stats reveal">
      <div><b>7</b><span>PHP versions, side by side</span></div>
      <div><b>8</b><span>services, one click each</span></div>
      <div><b>0</b><span>containers</span></div>
      <div><b>0</b><span>accounts to create</span></div>
    </div>
  </div>
</section>

<section class="section section-alt" id="faq">
  <div class="wrap">
    <div class="section-head reveal"><span class="eyebrow">Questions</span><h2>Asked before installing</h2></div>
    <div class="faq">
      <?php foreach ($faq as [$q, $a]): ?><details><summary><?= e($q) ?></summary><p><?= $a ?></p></details><?php endforeach ?>
    </div>
    <p style="text-align:center;margin-top:36px"><a class="more" href="/docs/compare/">Compared with Herd, Yerd, Lerd and Valet <?= icon('arrow') ?></a></p>
  </div>
</section>

<section class="cta-band">
  <?= logo() ?>
  <h2>Open your folder.<br>They are all there.</h2>
  <p>A few minutes, one password, and every project you have answers to its name.</p>
  <div class="hero-cta" style="margin-top:32px"><a class="btn btn-primary" href="/docs/install/">Install it <?= icon('arrow') ?></a><a class="btn btn-ghost" href="<?= REPO ?>"><?= icon('github') ?> See the source</a></div>
</section>
<?php },
];
