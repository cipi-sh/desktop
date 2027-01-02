<?php

$faq = [
    ['Is the product tour a recording?', 'No: it is the interface of the app, with sample projects in place of yours. You can stop it and click what you like. No PHP runs there, and the assistant has its lines written. <a href="/tour/">The whole tour</a> has eighteen chapters.'],
    ['Is it free?', 'Yes, all of it. It is open source under the MIT licence and there is no paid version. The assistants are not ours: for those you use the subscription or the API key you have.'],
    ['Do I need a Cipi server, or an account?', 'Neither. Cipi Desktop works on its own, and there is nothing to sign in to. If you have servers with <a href="https://cipi.sh/">Cipi</a>, the same app <a href="/docs/servers/">runs them too</a>.'],
    ['Does it use Docker?', 'No. PHP, Node and the databases run as normal programs of your account, on your own files. Nothing to synchronise, and no virtual machine that eats your memory. See <a href="/docs/how-it-works/">how it works</a>.'],
    ['I use Herd, or Valet. Do I have to start again?', 'No. Cipi reads your sites from <a href="/docs/coming-from/">Herd, Valet, Lerd, Flock or EnvKit</a>, shows you what it would do, and leaves the other tool as it is.'],
    ['Do I have to leave my editor?', 'No. Your files stay where they are and your editor is one click away. The one in Cipi is there for the change that is not worth opening another window for, and for working with the assistant.'],
    ['Is it only for Laravel?', 'No. Any PHP project works, and Cipi finds the web root of Laravel, Symfony, WordPress, Drupal, CakePHP, CodeIgniter, Magento and others by itself. Anything that listens on a port, a Node application for example, can have a <a href="/docs/proxies/">name and a certificate</a> too.'],
    ['Does my code go anywhere?', 'Not by itself. When you write to an assistant, what you write and the files it reads go to the company that makes it, with your account. Everything else stays on your disk: <a href="/docs/privacy/">what leaves your computer, and when</a>.'],
    ['Why does it ask for my password?', 'Once, for three things only the system can do: trust the certificates of your sites, send <code>.test</code> names to Cipi, and answer on ports 80 and 443. The service itself never runs as root. You can also say no, and <a href="/docs/how-it-works/#no-root">work without</a>.'],
    ['Windows? Intel Macs?', 'Not supported. Cipi Desktop runs on macOS 13 or later with Apple silicon, and on Linux. The <a href="/docs/compare/#windows">comparison</a> says what to use instead.'],
    ['How does it differ from Yerd?', 'The part that serves your sites is based on <a href="https://github.com/forjedio/yerd">Yerd</a> by Forjed, and we thank them for it. Around it Cipi adds everything else on this page. If you want only the local environment, <a href="/docs/compare/#yerd">Yerd is a good choice</a>.'],
];

/** The sidebar of the app: icon, name, what it is for, three things it does, its picture, its film or its screen, its page. */
$areas = [
    ['laptop', 'Local', 'Your projects, each at its .test address', ['The PHP and the Node each one needs, side by side', 'MySQL, PostgreSQL, Redis and others, one click each', 'Mail caught, requests timed, N+1 found'], 'sites', 'new', '/sites', '/docs/sites/'],
    ['bot', 'AI Agent', 'One assistant for all your projects', ['“What is left to do?”, asked once and answered for each', 'Brings what you built in one project into another', 'Only the projects you choose, and every change can be undone'], 'agent', 'agent', '/agent', '/docs/assistant/'],
    ['lightbulb', 'Brief', 'What a project has to become', ['A page of questions, your thoughts, the files you were given', 'Drawings of how it works, made of boxes and arrows', 'Plain text in the project: the assistant reads it too'], 'brief', 'plan', '/brief/portal', '/docs/brief/'],
    ['tasks', 'Tasks', 'A board for each project', ['Written by you, or made from the brief', 'Done by you, or by the assistant one at a time', 'Nothing is done until you have checked it'], 'tasks', 'plan', '/tasks/portal', '/docs/tasks/'],
    ['book', 'Docs', 'How it works, written down', ['Pages in a tree, committed with the code', 'A note when the code a page talks about has changed', 'Read by who joins the project, and by the assistant'], 'docs', 'docs', '/docs/portal/bookings', '/docs/project-docs/'],
    ['server', 'Servers', 'If you deploy with Cipi', ['Apps, releases, logs and health of each server', 'Deploy from the window where you wrote it', 'It stays out of the way until you connect one'], 'server', '', '/servers', '/docs/servers/'],
    ['terminal2', 'SSH', 'Every server by its name', ['Tabs, split panes and the files beside them', 'Keys from your passwords, or from your agent', 'Production is red, and asks before you paste'], 'terminal', 'ssh', '/ssh', '/docs/ssh/'],
    ['database2', 'Databases', 'MySQL, PostgreSQL, SQLite, Redis', ['The ones of this computer are already connected', 'The others through SSH, read-only if you want', 'A diagram to move, search and print'], 'diagram', 'diagram', '/sites/crm/database', '/docs/database-client/'],
    ['braces', 'API', 'Requests, collections, checks', ['Finds the OpenAPI file of your sites by itself', 'Reads and writes Postman and OpenAPI', 'Runs a whole collection and says what failed'], 'api', 'api', '/api/r/r-customers', '/docs/api/'],
    ['key', 'Passwords', 'By client, in one encrypted file', ['One-time codes under the password', 'Reads 1Password, Bitwarden, KeePass and others', 'Filled in by an extension in Chrome, Firefox and others'], 'vault', '', '/vault/passwords', '/docs/vault/'],
    ['git', 'Git', 'What each repository is waiting for', ['Changes, commits to push, conflicts, all in a list', 'Commit a file, or a piece of it', 'Stops you before a key or a password goes in'], 'git', 'git', '/git', '/docs/git/'],
    ['images', 'Images', 'Lighter, cropped, cut out', ['Removes a background on this computer', 'Colours, effects, crop, WebP and AVIF', 'Finds the heavy ones of a site, and makes them light'], 'images', 'images', '/images/site/crm', '/docs/images/'],
    ['shieldcheck', 'Security', 'Your sites, looked at all day', ['Packages with known holes, keys in the code, open settings', 'Why it matters, and the line to change', 'Laravel read by Checkpoint, WordPress by its checksums'], 'security', 'security', '/security', '/docs/security/'],
    ['tool', 'Toolbox', 'The twenty tabs you look for each time', ['JWT, cron, regular expressions, DNS, certificates', 'Paste something: it knows which tool reads it', 'Checks speed, search and headers of a page'], 'toolbox', 'toolbox', '/toolbox', '/docs/toolbox/'],
];

/** From the first note to the server: title, text, film, picture, more. */
$story = [
    ['Write down what it has to do', 'Who it is for, what has to work first, what stays out. Add the sheet the client sent you and a drawing of how it works. The tasks come out of it, in order.', 'plan', 'brief', '/docs/brief/', 'Brief and tasks'],
    ['Get it running', 'Cipi reads the project and lists what it is missing: packages, the .env, the database, mail, the queue, the scheduled tasks. Untick what you do not want. A WordPress gets its database, its login and its address.', 'setup', 'site-setup', '/docs/setup/', 'The wizard'],
    ['Write it', 'Click a class and you are in it, rename a method everywhere, with the keys of VS Code and a terminal with the right PHP. And an assistant beside it, that shows each change before it makes it and can take it back.', 'code', 'site-code', '/docs/code/', 'The editor'],
    ['See what it really does', 'Use the site, then look: each request with its queries, the mail it sent, the answers of its API. The same query forty-eight times is not a feeling, it is a line of a file.', 'slow', 'insights-requests', '/docs/insights/', 'Insights'],
    ['Put it online, and know what is there', 'What is here, on GitHub and on the server, side by side, with the next thing to do. And the real database, brought here with the names, emails and phones made up on the way.', 'online', 'site-online', '/docs/online/', 'What is online'],
    ['Keep it well', 'A package with a known hole, a key that ended up in the code, a plugin that was taken down. Cipi looks at every site while you do something else, and tells you when there is something new.', 'security', 'security-site', '/docs/security/', 'Security'],
];

return [
    'path' => '/',
    'title' => 'Cipi Desktop: from git clone to online, in one window',
    'seo_title' => 'Cipi Desktop: local PHP environment, and everything beside it',
    'description' => 'Your PHP projects on .test with the editor, an AI assistant, databases, SSH, an API client and security checks in one window. Without Docker. Free, open source, for macOS and Linux. Take the product tour.',
    'layout' => 'home',
    'og' => ['title' => 'From git clone to online, {in one window}', 'kicker' => 'For macOS and Linux'],
    'faq' => $faq,
    'body' => function () use ($faq, $areas, $story) { ?>

<section class="hero">
  <div class="wrap wrap-wide hero-in">
    <h1>From git clone to online, <span class="mark">in one window</span></h1>
    <div class="hero-side">
      <p class="lede">Cipi Desktop serves your PHP projects on <code>.test</code>, and keeps beside them all that a project asks for: the editor and an assistant, the databases, the servers, the API, the board with what is left to do.</p>
      <div class="hero-cta">
        <a class="btn btn-primary" href="<?= REPO ?>/releases/latest"><?= icon('download') ?><span data-os>Download</span></a>
        <a class="btn btn-ghost" href="#tour" data-tour="here"><?= icon('play') ?>Take the product tour</a>
      </div>
      <p class="tagline">macOS on Apple silicon, and Linux · <strong>free and open source</strong></p>
    </div>
  </div>
  <div class="wrap wrap-wide">
    <?= player(['setup', 'code', 'slow', 'online', 'api', 'plan'], ['auto' => true, 'id' => 'tour', 'shot' => 'sites']) ?>
    <p class="hero-note">The tour runs on the app itself, with sample projects. Press <strong>Explore</strong> and click what you like, or see <a href="/tour/">all twenty-two chapters</a>.</p>
  </div>
</section>

<section class="section" id="inside">
  <div class="wrap wrap-wide">
    <div class="head">
      <h2>Fourteen tools, one sidebar</h2>
      <p>They know the same projects. The security check opens the file at its line, the board comes from the brief, the database of a site is connected already.</p>
    </div>
    <div class="map" data-tabs>
      <div class="map-cells" role="tablist" aria-label="The tools of Cipi Desktop">
        <?php foreach ($areas as $i => [$icon, $name]): ?><button type="button" role="tab" id="area-<?= slugify($name) ?>" aria-controls="of-<?= slugify($name) ?>" aria-selected="<?= $i === 0 ? 'true' : 'false' ?>" tabindex="<?= $i === 0 ? '0' : '-1' ?>"><?= icon($icon) ?><span><?= e($name) ?></span></button><?php endforeach ?>
      </div>
      <?php foreach ($areas as $i => [$icon, $name, $what, $does, $picture, $film, $route, $more]): ?>
      <div class="map-panel" role="tabpanel" id="of-<?= slugify($name) ?>" aria-labelledby="area-<?= slugify($name) ?>"<?= $i === 0 ? '' : ' hidden' ?>>
        <div class="map-text">
          <h3><?= e($what) ?></h3>
          <ul><?php foreach ($does as $d): ?><li><?= e($d) ?></li><?php endforeach ?></ul>
          <div class="map-go">
            <?= $film !== '' ? watch($film) : '' ?>
            <button type="button" class="watch watch-use" data-tour="use" data-route="<?= e($route) ?>"><?= icon('pointer') ?><span>Explore it</span></button>
          </div>
          <a class="more" href="<?= $more ?>">More about <?= e($name) ?> <?= icon('arrow') ?></a>
        </div>
        <?= shot($picture, 'Cipi Desktop, '.$name.': '.$what, ['bare' => true, 'sizes' => '(max-width: 980px) 100vw, 860px']) ?>
      </div>
      <?php endforeach ?>
    </div>
  </div>
</section>

<section class="section section-alt" id="day">
  <div class="wrap wrap-wide">
    <div class="head">
      <h2>One project, from the first note to the server</h2>
      <p>Each step leaves something for the next one. Start from where you are: a project you have already begins at the second.</p>
    </div>
    <div class="story" data-story>
      <ol class="story-steps">
        <?php foreach ($story as $i => [$title, $text, $film, $picture, $more, $label]): ?>
        <li<?= $i === 0 ? ' class="is-on"' : '' ?>>
          <h3><?= e($title) ?></h3>
          <p><?= e($text) ?></p>
          <div class="story-pic"><?= shot($picture, 'Cipi Desktop: '.$title, ['bare' => true]) ?></div>
          <div class="story-go"><?= watch($film) ?><a class="more" href="<?= $more ?>"><?= e($label) ?> <?= icon('arrow') ?></a></div>
        </li>
        <?php endforeach ?>
      </ol>
      <div class="story-stage" aria-hidden="true">
        <?php foreach ($story as $i => [, , , $picture]): ?><div class="story-shot<?= $i === 0 ? ' is-on' : '' ?>"><?= shot($picture, '', ['bare' => true, 'link' => false, 'sizes' => '(max-width: 980px) 1px, 900px']) ?></div><?php endforeach ?>
      </div>
    </div>
  </div>
</section>

<section class="section" id="local">
  <div class="wrap wrap-wide">
    <div class="head">
      <h2>Underneath, your computer does the serving</h2>
      <p>You choose a folder, and every project in it answers to its name. No containers, no web server to configure, and your own files.</p>
    </div>
    <div class="local">
      <div>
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
        ], ['title' => 'What you click, typed']) ?>
        <p class="local-note">One service, written in Rust, answers the browser. It runs as you and never as root. <a href="/docs/how-it-works/">How it works, piece by piece</a>.</p>
      </div>
      <dl class="spec">
        <?php foreach ([
            ['/docs/php/', 'PHP', '8.2 to 8.6 at the same time, one for each site. 7.4 to 8.1 for the project from 2019'],
            ['/docs/node-and-tools/', 'Node', 'From the .nvmrc, without nvm. Composer, Bun, pnpm and WP-CLI too'],
            ['/docs/https/', 'HTTPS', 'A switch, and the padlock is there. Passkeys and webhooks behave as online'],
            ['/docs/services/', 'Databases', 'MySQL, MariaDB, PostgreSQL, MongoDB, Redis, Meilisearch, S3 storage, Reverb'],
            ['/docs/mail/', 'Mail', 'What your projects send is caught here. Nobody gets the test you sent to everybody'],
            ['/docs/observability/', 'Observability', 'Requests, exceptions, logs and queues of every site, the N+1 with its file and its line, nothing added to the project'],
            ['/docs/processes/', 'Processes', 'Vite, Horizon and the queue start with the site and stop when you leave it'],
            ['/docs/sharing/', 'Share', 'A public address while a call lasts: Cloudflare without an account, ngrok or zrok'],
            ['/docs/lan/', 'Phone', 'Scan a code, and hold the site in your hand'],
            ['/docs/project-file/', 'One file', 'Commit .cipi.toml, and a colleague has your site with one command'],
            ['/docs/doctor/', 'Doctor', 'Says who has taken port 3306, and how to get it back'],
        ] as [$href, $name, $text]): ?><div><dt><a href="<?= $href ?>"><?= e($name) ?></a></dt><dd><?= e($text) ?></dd></div><?php endforeach ?>
      </dl>
    </div>
    <div class="agents">
      It finds its way around
      <ul><li>Laravel</li><li>Symfony</li><li>WordPress</li><li>Statamic</li><li>Drupal</li><li>CodeIgniter</li><li>CakePHP</li><li>Slim</li><li>Magento</li></ul>
    </div>
  </div>
</section>

<section class="section section-dark" id="ai">
  <div class="wrap wrap-wide">
    <div class="ai">
      <div class="ai-text">
        <h2>Bring the assistant you already pay for</h2>
        <p>Claude Code, Codex or Cursor, as their makers ship them. You sign in with your subscription, or with an API key that stays in the keychain of this computer.</p>
        <dl>
          <div><dt>It is where the work is</dt><dd>Beside the code, on the board, in the docs, on a security problem. Or in an area of its own, with all your projects.</dd></div>
          <div><dt>It knows what you wrote</dt><dd>The brief and the docs are files of the project. It reads them before it starts, and so does one that runs outside Cipi.</dd></div>
          <div><dt>It has your tools</dt><dd>Sentry, a browser, a script of yours: add an <a href="/docs/mcp-servers/">MCP server</a> once, for every project or for one, and all three have it.</dd></div>
          <div><dt>It can stay at home</dt><dd>If your computer is powerful enough, Cipi proposes a <a href="/docs/local-models/">model that runs on it</a>: free, offline, and your code goes nowhere.</dd></div>
          <div><dt>You decide how far it goes</dt><dd>It can only propose, ask before each change, or go to the end. Every change shows its diff, and one click takes it back.</dd></div>
          <div><dt>It gets along with the others</dt><dd>Where a project uses <a href="https://larapilot.web.ap.it">Larapilot</a> or <a href="https://partitura.web.ap.it">Partitura</a>, those lead the work, and their stories are on the same board.</dd></div>
        </dl>
        <div class="story-go"><?= watch('agent', 'See it answer') ?><a class="more" href="/docs/assistant/">The assistant <?= icon('arrow') ?></a></div>
      </div>
      <div class="ai-media">
        <?= str_replace(['on-light', 'on-dark'], ['off', 'on'], shot('agent', 'The AI Agent, after it looked at every project: what is left to do in each', ['bare' => true])) ?>
        <?= code('claude mcp add --scope user cipi-local -- cipi-local mcp', 'bash', 'And from outside, through MCP') ?>
      </div>
    </div>
  </div>
</section>

<section class="section" id="yours">
  <div class="wrap wrap-wide">
    <div class="secure">
      <div class="feature-text">
        <h2>No account. No telemetry. No cloud of ours.</h2>
        <p>Projects, databases, mail, passwords: files on your disk, and nobody hears how you use them. What the app downloads is signed, and checked before it runs.</p>
        <a class="more" href="/docs/privacy/">What leaves your computer, and when <?= icon('arrow') ?></a>
      </div>
      <div class="connectors">
        <?php foreach ([
            ['shield', 'Never root', 'One small helper asks for your password, and ends', '/docs/how-it-works/#privileges'],
            ['lock', 'Closed to the network', 'Databases and mail answer to this computer only', '/docs/privacy/#network'],
            ['fingerprint', 'Without admin rights', 'It works on a company laptop too', '/docs/how-it-works/#no-root'],
            ['refresh', 'Clean to remove', 'One command takes back what it set', '/docs/install/#uninstall'],
            ['swap', 'Easy to switch', 'It reads your sites from Herd or Valet, and leaves them there', '/docs/coming-from/'],
            ['code', 'Open source, MIT', 'All in one repository, no paid version', REPO],
        ] as [$i, $n, $t, $href]): ?>
          <a class="connector" href="<?= $href ?>"><?= icon($i) ?><span><b><?= e($n) ?></b><span><?= e($t) ?></span></span></a>
        <?php endforeach ?>
      </div>
    </div>
  </div>
</section>

<section class="section section-alt" id="get">
  <div class="wrap wrap-wide">
    <div class="head">
      <h2>A few minutes from now</h2>
      <p>One file to download, one password to type. Most of the time goes to PHP, that has to arrive.</p>
    </div>
    <div class="get">
      <div class="get-os">
        <h3>macOS</h3>
        <p>13 or later, on Apple silicon.</p>
        <ol><li>Download the <code>.dmg</code></li><li>Drag <strong>Cipi</strong> to Applications</li><li>Open it, and choose your folder</li></ol>
        <a class="btn btn-primary" href="<?= REPO ?>/releases/latest"><?= icon('download') ?>Download for macOS</a>
      </div>
      <div class="get-os">
        <h3>Linux</h3>
        <p>Ubuntu, Debian, Fedora, Arch. x86-64 or arm64.</p>
        <?= code("sudo apt install ./Cipi_Linux_x86_64_v*.deb
sudo dnf install ./Cipi_Linux_x86_64_v*.rpm
sudo pacman -U ./Cipi_Linux_x86_64_v*.pkg.tar.zst", 'bash', 'The one of your distribution') ?>
        <a class="btn btn-primary" href="<?= REPO ?>/releases/latest"><?= icon('download') ?>Download for Linux</a>
      </div>
    </div>
    <p class="get-more"><a class="more" href="/docs/install/">Everything about installing it <?= icon('arrow') ?></a> <a class="more" href="/docs/compare/">Compared with Herd, Yerd, Lerd and Valet <?= icon('arrow') ?></a></p>
  </div>
</section>

<section class="section" id="faq">
  <div class="wrap wrap-wide asked">
    <div>
      <h2>Asked before installing</h2>
      <p class="asked-more">Something else? <a href="<?= REPO ?>/issues">Ask on GitHub</a>.</p>
    </div>
    <div class="faq">
      <?php foreach ($faq as [$q, $a]): ?><details><summary><?= e($q) ?></summary><p><?= $a ?></p></details><?php endforeach ?>
    </div>
  </div>
</section>

<section class="cta-band">
  <?= logo() ?>
  <h2>Open your folder.<br>They are all there.</h2>
  <p>Or look around first: the product tour takes a few minutes.</p>
  <div class="hero-cta"><a class="btn btn-primary" href="<?= REPO ?>/releases/latest"><?= icon('download') ?>Download</a><a class="btn btn-ghost" href="/tour/"><?= icon('play') ?>Take the product tour</a></div>
</section>
<?php },
];
