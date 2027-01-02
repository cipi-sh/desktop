# Changelog

What changes in each version of Cipi for desktop. The section of a version is
also the text of its GitHub release, and its first sentences are what the app
shows under *What's new*. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [3.3.0] - Unreleased

### Added

- **Cipi links**: a server with Cipi 6.4 puts itself, or one of its apps, in a link, with its
  SSH connection, its databases and their passwords. Click it, or paste it in Servers, SSH,
  Databases or Passwords, and enter its code: you see who and where before anything is
  saved, and what you already have only gets its new password. Where the server takes a
  key, you choose yours. A link made with `--api` can also add the server to Servers, if you
  say so. A click alone does nothing but open that window.

## [3.2.0] - Unreleased

### Added

- **The editor reads the code** of the site. ⌘ click (Ctrl click) on a class, a method, a
  view or a route goes to where it is defined; ⇧F12 says where it is used, and ⌥⇧H what it
  inherits from and what inherits from it. It suggests what there is while you write, and
  says what a name is under the mouse. In full for PHP and Laravel, and by names and
  imports for Go, Rust, JavaScript, TypeScript, Vue, Python, Ruby and Java.
- **Change it everywhere**: rename a class, a method or a property, move a class to
  another namespace, extract a variable or a method, write the methods an interface asks
  for, put the imports in order. You see every line before, and take it all back with one
  click.
- **The keys of VS Code**, on a Mac and on Linux, with a palette of all the commands
  (⇧⌘P) and a page that lists them (⌘K ⌘S).
- **The code is laid out** when you save it: for Go from the start, and for the others when
  you turn it on. It uses what the project has, or the computer: gofmt and goimports, Pint,
  PHP CS Fixer, Prettier, Biome, rustfmt, Ruff, RuboCop and others. The new **Code
  editor** page of Settings chooses the tool and its rules for each language, and turns it
  off for one site or for all.
- **Open in your IDE**, above the file, opens it at the same line, in the text editor of the
  computer when there is no IDE, or in the terminal.
- **Observability**, in Local, tells how every site is doing, whatever it is made with: who
  takes the processor and the memory, what was asked and how long it took, the slow pages
  and the heaviest queries, each different **exception** with its steps and its line of
  code, every **log** in one place, what waits and what failed in the **queues** of
  Laravel, Symfony and WordPress, and what each site does by itself and when. One site or
  all of them, with nothing added to the projects. Insights is the part of it that opens a
  request.
- **Symfony in New site**: a web app, an API with API Platform or the skeleton alone, in the
  newest version or in 7.4 with its long-term support. Cipi makes the database and writes
  its address, the site's and the mail catcher's in `.env.local`.
- **Database** is a tab of the site. It opens the database its settings name, with all that
  Databases has: tables, queries, structure, import and export. It starts the service when
  it is stopped, makes the database when it is missing, and opens any other connection in
  the same place. Also for SQLite files, and for the Redis of the site.
- **Diagram** draws a database: the tables, their columns and what ties them, on a canvas
  to move and zoom. Click a table to follow its ties, search, choose which tables to show,
  and put them where you like. It is exported as PNG, SVG, PDF, Mermaid or DBML, and
  printed on one sheet or on several to join. Ties that the database does not declare are
  guessed from the names, and dashed. A single table has its own, with those around it.
- **Models on your computer**: Cipi looks at the chip, the memory and the graphics, and
  proposes a coding model that runs well there. It gets it, and [Ollama](https://ollama.com)
  with it, and then **This computer** is one of the accounts of Claude Code and Codex: free,
  offline, and without sending your code anywhere. Any other model of Ollama's library goes
  too. It says what each takes and how fast it is on your computer, and says so when a
  computer is not for this. Settings → Local models.
- **Passwords in the browsers**: an extension for Chrome, Chromium, Edge, Brave, Arc, Opera,
  Vivaldi, Firefox, LibreWolf and Zen. It fills in what you choose, offers to keep what you
  type and makes new passwords, beside any other password manager. It talks to Cipi inside
  your computer, once you have allowed that browser. One switch, or ⌥⇧O, turns it off: then
  nothing of it is in any page. **In the browsers**, in Passwords and in Settings, has the
  steps. Until it is in the stores, Firefox forgets it when it closes.

### Changed

- **The column of Local** is always there on its pages: nothing folds it away any more. On
  the page of a site, which needs the width, a menu at the top has the same pages, beside
  the list of the sites and the one you are on.
- **Every list of Local** shows all it has, in alphabetical order. The sites had the first
  ten and "+36 more", and the starred ones first; now a site is always at its letter. The
  same goes for services, tools, packages and the releases of Node on the Overview, and
  Insights lists every issue it found.
- **Insights records every site** from the start: less than a millisecond for each request,
  the last 24 hours, 2 GB at most. Pause a site to leave it out, or turn off **Record every
  site** in its settings to choose them one by one as before.
- **All sites** is a button of the Overview.
- **The assistant beside the code** opens over it in a narrow window, where it left no room
  for the file.

### Fixed

- The errors of a PHP site without a framework were shown on the page and written nowhere.
  PHP writes them now, unless the settings of the site say `log_errors = off`.
- A database that is not there any more left its tables loading forever.
- The wizard gave Symfony a version of MariaDB that Doctrine refuses, such as `11.4`.
- Scrolled sideways, the code went through the numbers of its lines.

## [3.1.1] - 2027-01-02

Pictures, drawings and attachments are saved again. In 3.1.0 whatever held a file never
arrived whole, and the background of a picture could not be removed.

### Fixed

- **Files sent by the window** arrive: saving a picture in Images, a drawing or a file in
  Brief, an attachment in Docs or in a conversation with an assistant. Each of them said
  that it did not arrive whole.
- **Remove the background** downloads what finds the subject. It took the page that sends
  to the file for the file.
- **The editor of a site** keeps what you write in the file you write it in. After going
  from one tab to another and opening a file that was closed, it could land in the text of
  another open file.
- What is large, like a picture or the output of a terminal, reaches the window as it is.
  It was turned into text and back, which took longer and more memory.

## [3.1.0] - 2027-01-02

A site has a page of its own, so you can work on it without leaving Cipi: a wizard that
sets it up, an editor with terminals and an assistant, its settings, and what is online.
Around the code there are four new areas: Brief, for what a project should become; Tasks,
for the work, done by you or by an assistant; Docs, for how it works; and AI Agent, one
assistant for all your projects. API, Images and Security are new too, and SSH, Databases
and Passwords are areas of their own. The libraries with published vulnerabilities are on
their fixed versions.

### Added

- **Set up with the wizard**: what a site is missing, done in one go. Packages, `.env`,
  HTTPS, the database, mail, Redis, the queue worker, the scheduled tasks and the front
  end; for WordPress also its configuration, its installation and its login.
- **The code of a site**, inside Cipi: files, tabs, search and replace, a check of PHP
  when you save, Pint and Prettier, what changed since the last commit, and terminals with
  the PHP and Node of the site.
- **An assistant** beside the code: Claude Code, Codex or Cursor, with the subscription
  you have or an API key. Every change can be undone, message by message.
- **The .env of a site**, or its `wp-config.php`, with what does not fit how
  the site is served and a button that corrects it.
- **Online**: where the code is between here, the remote and the server, what differs, the
  one thing to do next, and the steps for a site that is not online yet.
- **The online database, here**, through SSH: as it is, or with the people in it made up.
- **Brief**: a page of questions, thoughts, drawings and documents for each project, in
  `.brief`. Assistants read it, and make the tasks from it. It also works before there is a
  project, and hands over to Larapilot or Partitura where they are in use.
- **Tasks**: a board for each project. Do a task yourself, give it to an assistant, or let
  it work through the backlog; what it finishes waits for you to check it. The stories of
  Larapilot and Partitura are on the same board.
- **Docs**: the pages on how a project works, in `.docs`, committed with the code. An editor
  with drawings, history, and a search over all the projects. A page says when the code it
  talks about changed after it.
- **AI Agent**: Claude Code, Codex or Cursor over all your projects at once. If you want, it
  runs Cipi too.
- **MCP servers** for Claude Code, Codex and Cursor, added once for all three: for every
  project, for one, or for the whole team in `.mcp.json`. Paste an address, a command or
  the JSON of its instructions, choose your own script, folder or `.mcpb` bundle, or take
  the ones your other programs have. Cipi tries it, signs in, and shows its tools.
- **API**: a client for APIs, with collections, environments and checks. It finds the APIs
  of your sites, and reads and writes OpenAPI, Swagger and Postman.
- **Security**: a watch over all your sites, in five stages, with Checkpoint for Laravel
  and the releases of WordPress.org for WordPress. Each problem comes with the way to solve
  it. It is off until you turn it on.
- **Images**: remove the background, enhance, colours, looks, crop, tilt, and save as WebP,
  AVIF, JPEG, PNG or ICO while you see what it weighs. The heavy pictures of a site are
  made lighter together, and the code that names them follows.

### Changed

- **Settings** are in pages with names that say what is in them, and a search that takes
  you to the one you need. What belongs to a site is together in its own **Settings**: PHP,
  Node, HTTPS, folder, domains, processes and MCP servers.
- **SSH, Databases and Passwords** are areas of their own, in place of Vault. The sidebar of
  the first two lists every connection by project, with its name and address.
- **Toolbox** starts from one box: write what you need, or paste what you have and it says
  which tool reads it. Tools can be pinned, and every one has an example.
- **Code** and **Terminal** of a site open inside Cipi. Your own editor is in the menu.

### Fixed

- A server saved after the SSH page had been closed once had no name in its tab, and was
  not in the list.
- The tools of the Toolbox read addresses with a password or an IPv6 host wrong, rounded
  large numbers in JSON, and lost some options of `curl`.

### Security

- **The MCP servers that come with a project** do not start until you look at them and say
  yes, and again if they change. Claude Code would have started them without asking.
- **TLS and certificates**: rustls 0.23.46 and rustls-webpki.
- **The local DNS** answers with hickory-dns 0.26.
- **Archives and S3 replies**: zip 9 and quick-xml 0.41. Dates: time 0.3.47 or later.
- **The interface**: Vue 3.5.49 and DOMPurify, which cleans the messages in the mail
  viewer; and what builds and tests it (Vite 7, Vitest 5, jsdom 31).

## [3.0.0] - 2026-12-28

Cipi for desktop is rebuilt: a complete local environment, now on Linux too, next
to your Cipi servers, your repositories and an encrypted vault with a terminal and
a database client. See [Coming from Cipi for Mac 2](https://github.com/cipi-sh/desktop/blob/main/docs/guide/upgrading-from-cipi-2.md).

### Added

- **Linux**: packages for Debian and Ubuntu, Fedora and Arch, and a headless
  install for computers without a screen.
- **A new local environment**, based on [Yerd](https://github.com/forjedio/yerd).
  Many PHP versions side by side with Xdebug and coverage, Node per site, seven
  database, cache, search and storage engines, reverse proxies, wildcard domains,
  site processes, Laravel Rust and Laravel Go, mail capture, and new projects from
  a wizard.
- **PHP 8.6**, next to 8.2 to 8.5 and, for old projects, 7.4 to 8.1. Xdebug, code
  coverage and the queries of Insights are not out for 8.6 yet: Cipi gets them when they
  are, says so where you choose a version, and sets up a new computer with the newest
  PHP that has everything.
- **`php` and `composer` follow the folder**: inside a site they run on the PHP that
  serves it. `cipi-local use 8.4 --terminal` changes one terminal only, until you
  close it, and `cipi-local use` says which PHP runs here and why.
- **In your terminal**, on the PHP page: whether your terminal runs Cipi's `php` and
  `composer`, with a button that puts them ahead of Herd's or Homebrew's, the default
  version, and Composer with its updates and the choice of a version to stay on.
- **Insights**: slow queries, N+1 and failed requests of each site, with its dumps,
  jobs and logs as they arrive.
- **Share** a site on a public address through Cloudflare, ngrok or zrok, or **on
  your network** with a QR code for the phone.
- **Doctor** says what is wrong with the local environment and fixes it.
- **`cipi-local`**, a command for everything the local environment does, and an MCP
  server for AI agents.
- **Vault**: passwords, each with one or more one-time codes (TOTP), tokens, notes,
  SSH connections and databases, in projects, encrypted on this computer. Import
  from other password managers, and export.
- **SSH**: a terminal in the app, files over SFTP, keys, and jump hosts.
- **Databases**: browse, edit, query, import and export MySQL, MariaDB, PostgreSQL,
  SQLite and Redis, here or on a server, through an SSH tunnel when it takes one.
- **Passwords a server says once** go into the vault with a click, as SSH and database
  connections that open.
- **Toolbox**: check a page for security, speed, search, accessibility and privacy, and a
  project for vulnerable packages, versions no longer supported and a `.env` that lost
  its example. DNS and mail records, certificates, requests and ports, and fifteen
  tools to convert, generate and try.
- **The Cipi suites**: Larapilot, Partitura, Checkpoint, the Cipi agent and the other
  packages go into a site, are set up, updated and run from its inspector, from the new
  **Suite** page or with `cipi-local packages`. Mario, Johnny, Hub and the other apps you
  host open from there too, and Mario, Hub, IndieStats and Newsletter connect as
  providers, next to your servers. `cipi-cli` installs from Tooling.
- **A command palette** (⌘K) over everything: pages, sites, servers, passwords.

### Changed

- **A new window**: five areas, Local, Servers, Vault, Git and Toolbox, in Cipi's own
  colours, light and dark.
- **A new icon**: the four squares of Cipi with a screen in the lime one, so that the app
  is easy to tell from the rest of the family.
- The local environment has a site of its own, with a comparison and a page for who comes
  from Herd, Valet or Lerd: [desktop.cipi.sh](https://desktop.cipi.sh/).
- The first run asks what you came for, and sets this computer up from one click.
- Folders and sites of Cipi 2 are offered for the new local environment. Its
  databases stay where they are, and the guide says how to export them.
- The command of the local environment is `cipi-local`, in place of
  `cipi-cli local`.

## [2.0.0] — 2026-12-08

Cipi for Mac becomes the place where an app lives its whole life: written on
`.test` with the stack of the server it will run on, followed branch by branch
to the servers, and run there. The app is rebuilt on **Tauri** with a Go
service, **cipid**, and updates itself — always asking first.

### Added

- **Local**: a local environment in place of Herd or Valet, matched to a Cipi
  server. Sites on `https://<name>.test` from parked folders or linked ones;
  PHP 8.1–8.6 per site, from the pin, `cipi.yml`, `.php-version` or the
  default; **MariaDB 11.4** compiled for the Mac, MySQL 8.4, PostgreSQL 16,
  Valkey and nginx mainline, installed on demand and checked against their
  SHA-256; databases on a case-sensitive volume, as on Linux.
  - A local certificate authority that can only sign `.test` names.
  - A mail catcher (SMTP on `127.0.0.1:2525`, an inbox per `MAIL_USERNAME`),
    `dump()` and `dd()` collected in the app, error and service logs.
  - Xdebug on demand: the `XDEBUG_SESSION` cookie sends a request to a PHP
    pool that has it.
  - `.env` checked against `env.required` of `cipi.yml`.
  - **A site bound to a Cipi app**: it links to the app and deploys it with
    one click.
- **Git**: a Git manager in place of GitHub Desktop. Each repository next to
  what every Cipi server runs of it — the apps and previews built from the same
  origin, the commit each one serves, how far a branch is ahead or behind.
  Fetch, pull with rebase, push, branch, checkout, stage, commit, stash,
  merge, promote a branch to the one a server deploys, open a preview. `.env`
  and files that look like secrets are never staged, there is no force push,
  and a production branch is never deleted.
- **Integrations**: the connectors of cipi/gui — Cloudflare, Hackly and the
  others — with their credentials in the Keychain; each connected provider has
  its page under **Infrastructure**.
- **New types of app**: WordPress (classic or Bedrock), Symfony (Messenger
  worker, scheduler), Laravel Rust and Laravel Go, each created with the
  options it takes; public repositories, read over https.
- **Previews of a branch**: listed under the app they come from, created,
  kept and deleted from the app's Previews tab.
- **Server → Domain**: the wildcard record under which Cipi answers every
  app's Git webhook and makes previews.
- The `.env` editor for every type of app deployed in releases.
- **Updates**: Cipi checks for a new version at launch and every six hours
  (Settings → Updates turns that off, *Check for Updates…* in the Cipi menu
  asks at any time). A new version shows a bar with what is new in it; nothing
  is downloaded until you choose *Install and restart* and confirm. The update
  is signed, and its signature is checked before it is installed.
- **cipi-cli inside the app**: *Cipi → Install Command Line Tool* links it into
  `/usr/local/bin`. Its profiles are your connections, and `cipi local …`
  drives the local environment.
- ⌘6 Local, ⌘7 Git, ⇧⌘O link a local site.

### Changed

- **Tauri v2 and cipid** in place of Electron: a smaller app on the system
  WebKit. cipid runs as a LaunchAgent, so local sites keep answering when the
  window is closed; it is restarted with the app when the app is updated.
- **API tokens in the macOS Keychain, shared with cipi-cli**: each server is
  a cipi-cli profile of the same name. The tokens of 1.x are moved at the first
  launch — macOS asks once to read "Cipi Safe Storage".
- The About section of Settings shows the shell and the version of cipid.

### Removed

- Intel Macs: Cipi for Mac 2 runs on Apple silicon, macOS 13 or later.

## [1.0.0] — 2026-11-23

The first version: cipi/gui as a Mac app for one operator, on Electron.

### Added

- Dashboard with the live status of every connected server.
- Apps of every server in one list — Laravel (FPM or Octane), Node (SPA,
  static, SSR) and custom PHP — with deploy, suspend and delete from the row,
  and the create form with Node presets, asset build and environment label.
- The app's page: configuration, healthcheck, Meilisearch, domains and SSL,
  routing, deploy with rollback, audit and live log, cipi.yml, `.env`,
  Composer `auth.json`, Artisan and whitelisted commands, basic auth, logs.
- Databases of every server: create, back up, restore (from a dump on the Mac,
  uploaded in chunks), rotate passwords, link to apps.
- The server's page: disk, PHP, Node, backups, engines, services, healthchecks,
  monitor, email, SSH keys, search, packages, Zero Trust, API IP whitelist.
- Jobs in an overlay with live output; macOS notifications and a Dock badge
  for jobs that end in the background.
- Tokens encrypted with a key in the macOS Keychain; import and export of
  connections without the tokens.

[3.0.0]: https://github.com/cipi-sh/desktop/releases/tag/v3.0.0
[2.0.0]: https://github.com/cipi-sh/desktop/releases/tag/v2.0.0
