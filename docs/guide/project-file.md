# Project File (.cipi.toml)

A `.cipi.toml` in a project's root describes how Cipi should serve that
project: its site name, PHP version, HTTPS, an optional Node version, extra
domains, response headers, path proxy rules, the services it needs and the PHP
extensions it expects. Commit it, and a teammate gets a working site with two
commands:

```sh
git clone git@github.com:acme/shop.git && cd shop
cipi-local init
```

`cipi-local init` reads the file, links the folder, installs the PHP and Node
versions it asks for when they're missing, installs and starts its services,
and reports every item as it goes. Running it again changes nothing that already
matches.

```toml
# Cipi project file. Commit it, then teammates run `cipi-local init`.
# Reference: https://github.com/cipi-sh/desktop/blob/main/docs/project-file.md

name = "acme"
php = "8.4"
secure = true
node = "22"
domains = ["*.acme", "admin.acme"]
extensions = ["imagick", "redis"]

[headers]
Access-Control-Allow-Origin = "*"

[proxy_rules]
"/app" = "http://127.0.0.1:3000"

[services]
mysql = "8.4"
redis = "*"
```

Every key is optional. See the [`.cipi.toml` reference](../project-file.md)
for each field, its validation and how it is written.

> [!TIP]
> **`.cipi.toml` is not `cipi.toml`**
>
> [`cipi.toml`](../configuration.md) is Cipi's own per-user state file,
> owned by the daemon. `.cipi.toml` (with the leading dot) is a small file you
> commit inside a project. Cipi reads it only when you apply it; it is never
> consulted while serving requests.

## Creating one

Run `cipi-local init` in a project folder that has no `.cipi.toml`. A short wizard
asks for the site name, PHP version, HTTPS, Node version, services, extra
domains and required PHP extensions, each prefilled from the site already
serving the folder (or from the folder name and your default PHP for a new
one). It then shows the file it will write and asks before writing it:

```text
$ cipi-local init
Site name [shop]:
PHP version [8.4]:
Serve over HTTPS? [y/N]: y
Node version (blank = not managed, `none` clears): 22
Services (comma list of engine[@version], e.g. mysql@8.4, redis): mysql@8.4, redis
Extra domains without the TLD (comma list, e.g. admin.acme, *.acme): admin.shop
Required PHP extensions (comma list, e.g. redis, imagick): redis

# Cipi project file. Commit it, then teammates run `cipi-local init`.
...
Write .cipi.toml and apply it? [Y/n]:
```

The site's existing response headers and path proxy rules are carried into the
file without a question. The daemon writes the file and applies it straight
away. The wizard needs a terminal: without one (or with `--json`), `cipi-local init`
in a folder without a file exits with a usage error.

To write the file from a site's current settings without any questions, use
**Export to .cipi.toml** in the desktop app (see [below](#in-the-desktop-app)).

## Applying one

With a `.cipi.toml` present, `cipi-local init` applies it and prints one line per
item. The only question it asks is whether to run the file's
[`[[processes]]`](./site-processes.md#sharing-processes-with-your-team), and only
when they declare commands you haven't approved yet:

```text
$ cipi-local init
Applying /Users/me/Code/shop/.cipi.toml
applied: linked shop
installed: PHP 8.4
applied: PHP 8.4
applied: HTTPS on
applied: domain admin.shop.test
installed: Node 22
applied: Node 22
installed: mysql 8.4.9
unchanged: redis *
unchanged: extension redis
done: 8 applied, 2 unchanged, 0 warning(s), 0 failed
```

Each line starts with what happened: `applied:`, `installed:`, `started:`,
`unchanged:`, `warning:` or `failed:`. The job runs in the daemon, so the
desktop app and the CLI apply a file identically.

What apply does, in order:

1. **Site.** A folder that isn't a site yet is linked under `name` (or the
   folder name when `name` is absent, the same rule as `cipi-local link`). A folder
   that is already linked keeps its name. A parked folder whose name differs
   from `name` is linked under `name`; its parked PHP version and HTTPS setting
   carry over unless the file sets them, and so does a web root you set by
   hand (otherwise the linked site auto-detects it).
2. **PHP, HTTPS, domains, headers and path rules.** Each declared value is set
   on the site. Domains get your TLD appended, so `admin.acme` becomes
   `admin.acme.test`. A path rule whose prefix the site already has with a
   different upstream is repointed.
3. **Node.** The `node` selector becomes the site's saved Node preference.
4. **Processes.** Each `[[processes]]` entry is added to the site, or replaces
   the same-named process, then the site's processes are put in the file's
   order (any you added locally go after them), and `idle_timeout` is set. Because these are commands
   that will run on your machine, apply first shows every one in full and asks;
   see [Site Processes](site-processes.md#sharing-processes-with-your-team).
5. **Services.** Each service is installed and started as needed.
6. **Extensions.** Each extension is checked against the site's PHP version.

Apply only **adds and updates**. Nothing missing from the file is removed: a
domain, header or path rule you added locally stays.

### Installs

Apply installs what the file needs and you don't have yet: a PHP version, a
Node release matching `node`, and service engines. Each install is its own
`installed:` line, and only happens when you run `cipi-local init` or apply from the
app. Legacy PHP versions (before 8.2) are never installed this way: that item
fails with the `cipi-local install php <version> --legacy` command to run first.

### Warnings and failures

Apply never overrides something that belongs elsewhere. These are reported as
`warning:` lines and the job still succeeds:

- a domain another site already serves (`...; skipped`);
- a folder linked under a different name than `name`;
- a service installed only at a version outside the declared one (with the
  `cipi-local service change-version` command to switch it);
- a required extension that isn't available (with the `cipi-local xdebug on` or
  `cipi-local php ext add` command to fix it);
- a `.nvmrc` or `.node-version` that pins a different Node version.

A `failed:` line is an item that couldn't be applied, such as a download
that failed while offline or a legacy PHP version that isn't installed. The
other items still run, the site stays linked, and the job ends as failed with
"N item(s) could not be applied". `cipi-local init` then exits `1`. Fix the cause
and run `cipi-local init` again.

## Services and version prefixes

A service's value is a version **prefix**, compared part by part: `"8.4"`
matches `8.4.9` but not `8.40.1`, `"8"` matches any `8.x`, and `"*"` matches
any version.

- A matching version is installed: it is started if it isn't running.
- Nothing is installed: the newest available version matching the prefix is
  installed and started.
- Only other versions are installed, or the service is set to run one that
  doesn't match: a warning, and nothing is switched.

The engines are `mysql`, `mariadb`, `postgres`, `mongodb`, `redis` and
`meilisearch`. For `mongodb`, pin a major or minor (`mongodb = "8"`): MongoDB
only offers the current patch of each release line, so a full patch can't be
newly installed once the next one ships. A matching version that is already
installed still satisfies the pin, since installed versions are checked first.
Apply doesn't create databases; use [`cipi-local db create`](../cli/db.md).

## Keeping the file in sync

Once a project has a `.cipi.toml`, changing the site with the usual commands
or in the desktop app writes the change back into the file:

| Change | Updates |
| --- | --- |
| `cipi-local use`, the PHP picker | `php` |
| `cipi-local secure` / `unsecure`, the HTTPS switch | `secure` |
| `cipi-local domain add` / `remove` / `primary` / `reset` | `domains` |
| `cipi-local header set` / `remove` | `[headers]` |
| `cipi-local proxy add` / `edit` / `remove` for a path rule | `[proxy_rules]` |
| `cipi-local node use <v> --site`, `cipi-local node unset --site` | `node` |

Only the key that changed is touched. The file is only updated when it already
exists (Cipi never creates one on its own), and it is rewritten only when its
content actually changes. Making a new domain primary adds it to `domains`
(which domain is primary is not stored in the file). Services, extensions,
processes and the idle timeout are not written back; exporting the site from the
desktop app includes its processes.

> [!WARNING]
> **Comments are not preserved**
>
> When Cipi rewrites the file it renders it fresh: keys in a fixed order, arrays
> and tables sorted, and the two-line header comment at the top. Any comments or
> formatting of your own are lost on the first write-back.

A `.cipi.toml` that is a symlink, larger than 64 KiB, or invalid is never
rewritten, and `cipi-local init` refuses to apply it.

## Node precedence

The `node` key sets the site's **saved Node preference**, the same one
`cipi-local node use <version> --site` sets. Node's usual order still applies:

1. the nearest `.nvmrc` or `.node-version`, looking in the current directory
   and then each parent up to the project directory (in a directory that has
   both, `.nvmrc` wins; a file nearer the current directory wins over one
   further up, whichever kind it is),
2. then the saved preference (what `node` sets),
3. then the global default.

So a `.nvmrc` naming a different version wins over `node`; apply warns about it
and the wizard mentions it before the Node question. Leave `node` out to keep
Cipi from managing Node for the project at all. See [Node.js](node.md#per-site-versions).

## In the desktop app

- **Link an existing folder** looks for a `.cipi.toml` as soon as you choose a
  folder or type its path. When there is one, it shows **This folder has a
  .cipi.toml** with an **Apply it after linking** switch, on by default. The
  site name then comes from the file and the PHP and HTTPS controls are hidden;
  **Link site** applies the file, and a toast reports the result with its
  warning count. Turn the switch off to link the folder under a name you
  choose, with the default PHP version and HTTPS off; the PHP and HTTPS
  controls stay hidden because changing either later also updates the
  committed `.cipi.toml`. An invalid file is reported in the dialog and you
  can still link normally. If you click **Link site** before the lookup
  finishes and it finds a file, nothing is linked yet: the dialog shows the
  file and waits for a second click.
- A site's **···** menu has **Apply .cipi.toml**, which applies the file in the
  site's folder (useful for parked sites, which never pass through the Link
  dialog), and **Export to .cipi.toml**, which writes the site's current PHP,
  HTTPS, domains, headers, path rules and Node preference to the file. Export
  keeps the file's `name`, `[services]` and `extensions`, and a `node`
  selector that matches the saved preference (so `node = "22"` stays after a
  newer 22.x is installed). When a parked folder has also been linked under
  another name, the file belongs to the linked site: exporting the parked
  one is refused with an error naming the linked site to export instead.

## Limitations

- **Parked folders keep their parked name too.** Applying a file whose `name`
  differs from a parked folder's name links the folder under `name`, but the
  parked hostname keeps routing to it as well until you unpark the parent
  directory or rename the folder.
- **Whole-host proxies aren't supported.** `[proxy_rules]` covers path rules on
  the site, including the Reverb case; whole-host proxies are global names not
  tied to a project, so add them with [`cipi-local proxy add`](../cli/proxies.md).
- **Extensions are only checked.** Xdebug, FFI and custom extensions apply to
  every site on a PHP version, and a custom extension is a path on one machine,
  so apply reports what's missing and never changes them. It recognises
  extensions compiled into PHP, registered custom extensions, Xdebug when it
  is on, and the bundled pcov, which is CLI-only (use `phpcover`).
- **Node only.** Bun is a single, global tool in Cipi with no per-site version,
  so it can't be declared.
- **No per-site services.** A site's Reverb service (`reverb:<site>`) and other
  per-site services aren't part of the file.
- **Primary domains** and suppressed default domains aren't represented.
- **Symlinks are refused.** A `.cipi.toml` that is a symlink isn't read,
  applied or rewritten.
- **Comments are lost** when Cipi writes the file back (see above).

## See also

- [`.cipi.toml` reference](../project-file.md) - every field and rule.
- [`cipi-local init`](../cli/init.md) - the command, its output and exit codes.
- [Sites](sites.md) - parking, linking and domains.
- [Services & Databases](services.md) - installing and running engines.
