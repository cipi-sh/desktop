# Importing from Other Tools

Moving from [Laravel Herd](https://herd.laravel.com), [Laravel Valet](https://laravel.com/docs/valet),
[Lerd](https://github.com/lerd-env/lerd), Flock or EnvKit? Cipi reads the settings those tools keep for each project (its PHP version,
HTTPS, extra domains, services and, where they map cleanly, its processes) and writes them to the
project's [`.cipi.toml`](project-file.md), then applies that file. The other tool's own files are
only read: Cipi never edits, stops or uninstalls it, so you can keep it installed while you try
Cipi, and switch back at any time.

There are two ways in:

- **One project at a time**, from the Link dialog, a site's ··· menu or `cipi-local init`.
- **Everything a tool knows**, with the **Import from…** button on the Sites page or
  `cipi-local migrate <herd|valet|lerd|flock>`. This parks the tool's parked folders, links its sites,
  writes each project's settings and recreates its proxies.

Either way you see a preview first, and nothing is written until you accept it.

> [!TIP]
> **Import before you uninstall**
>
> Run the import while the other tool's files are still on disk. Stopping the tool (see
> [Clean your Mac first](https://cipi.sh/docs/desktop-clean-mac)) is fine; deleting its settings folder is not.

## What each tool's import reads

| Tool | Per project | Machine-wide (bulk import) |
| --- | --- | --- |
| Laravel Herd (macOS) | `herd.yml`, `.valetrc`, `.valetphprc` | Herd's Valet folder: `config.json` (TLD and parked folders), its `Sites` links, `Certificates`, and the isolated PHP and proxy markers in `Nginx` |
| Laravel Valet (macOS) | `.valetrc`, `.valetphprc` | `~/.config/valet`: `config.json` (TLD and parked folders), its `Sites` links, `Certificates`, and the isolated PHP and proxy markers in `Nginx` |
| Lerd | `.lerd.yaml` with `.lerd.local.yaml` on top, `.php-version` | `config.yaml` (TLD and parked folders) and `sites.yaml` (linked sites) |
| Flock | `.flockrc` in the folder and its parents | `config.json` (TLD, parked folders, sites and proxies) |
| EnvKit | `envkit.json` with `envkit.local.json` on top | Not read: EnvKit is imported one project at a time |

Cipi finds those files where each tool keeps them by default. Lerd's honour `XDG_CONFIG_HOME` and
`XDG_DATA_HOME`, and Flock's honour `FLOCK_HOME`, as seen by the Cipi daemon.

`.valetrc` and `.valetphprc` count for Herd only when Herd knows the folder (a link, a parked
folder or a `herd.yml`); otherwise they count for Valet. Herd's and Valet's machine registries,
and so their bulk import (**Import from…** and `cipi-local migrate`), are read on macOS only. Finding a
single project from `herd.yml`, `.valetrc` or `.valetphprc` works on any OS.

### What maps and what doesn't

Each tool's own precedence is kept. For Herd, an isolated PHP version wins over `herd.yml`, which
wins over `.valetphprc` and `.valetrc`. For Valet, an isolated PHP version wins over
`.valetphprc`, which wins over `.valetrc`. For Lerd, `.lerd.yaml` wins over `.php-version`, which
wins over `sites.yaml`. Domains lose the other tool's TLD and become Cipi [extra
domains](sites.md), so `admin.shop.test` becomes `admin.shop`.

| Tool | Imported | Listed as not imported |
| --- | --- | --- |
| Herd | Site name, PHP, HTTPS, aliases and extra links, services from `herd.yml` | `integrations`, `workspaces`, `app_server` and other `herd.yml` keys Cipi has no equivalent for |
| Valet | Site name, PHP, HTTPS, extra links | A custom `LocalValetDriver.php` |
| Lerd | PHP, Node, HTTPS, domains, services, Laravel `queue`, `schedule` and `horizon` workers, custom workers | Custom service definitions, `reverb` and `stripe` workers, `public_dir`, FrankenPHP and container settings, `db` (databases are not created) |
| Flock | PHP, Node, HTTPS, aliases and subdomains | Non-PHP site types, `server`, `worker`, `reverb`, `root` |
| EnvKit | PHP, extensions, domain and aliases, database engines as services, processes, the scheduler, queue workers | `php.ini` values, `tasks`, `hooks`, `web_server`, databases themselves, unsafe queue arguments |

Every setting that isn't imported is listed with the reason, so nothing disappears silently. A
`.nvmrc` or `.node-version` in the project always wins over a Node version from another tool,
because Cipi reads those files itself.

> [!NOTE]
> **An existing `.cipi.toml` always wins**
>
> A folder that already has a `.cipi.toml` is never offered an import. Edit or delete the file
> first if you want to replace it. A bulk import applies the existing file as it is instead.

## One project at a time

### In the desktop app

Open **New site** → **Existing folder** (or the command palette's **Link site**) and choose the
project. When another tool has settings
for it, a banner says so, with an **Import them** switch that is on by default. **Show what is
imported** opens the preview: the `.cipi.toml` Cipi will write, and the settings it leaves out.
When more than one tool knows the folder, pick one first. Turning the switch off links the folder
the usual way.

A site Cipi already serves (a parked folder, say) shows a small **Import** tag in the list when
another tool has settings for it. Its ··· menu then has **Import settings from {tool}…**, which
opens the same preview and writes and applies the file when you accept.

After you park a folder, a notice tells you how many of its projects other tools know, and offers
the bulk import when that tool's setup was found on this machine.

### From the terminal

In a folder without a `.cipi.toml`, [`cipi-local init`](../cli/init.md) offers the import
before its wizard:

```sh
cd ~/code/shop
cipi-local init
```

It prints the file it would write and the settings it leaves out, then asks. Answering no starts
the usual wizard instead. `cipi-local link` and `cipi-local park` print a one-line hint when the folder has
another tool's settings.

## Every site at once

**Import from…** on the Sites page, or `cipi-local migrate`, imports every site the tool knows on this
machine. Herd and Valet are only offered on macOS.

```sh
cipi-local migrate lerd
```

You first see the plan:

- **Parked folders** that Cipi will park (or already parks).
- **Sites**, each with what happens to it: linked, already a site, or served from its parked
  folder, and whether a `.cipi.toml` is written, or the one already in the folder is applied.
- **Proxies**, recreated as Cipi [reverse proxies](proxies.md), with HTTPS when the tool had it.
- **Conflicts**, such as a name another Cipi site already uses. Those sites are skipped with a
  warning; everything else still runs.

Nothing changes until you confirm. Without a terminal, `cipi-local migrate` only prints the plan; add
`--yes` to import without asking. `--json` prints the plan, or the job's result with `--yes`. See
the [command reference](../cli/sites.md#cipi-local-migrate).

## Processes need your permission

Some settings become [site processes](site-processes.md), such as Lerd's queue worker or EnvKit's
scheduler. Cipi runs those commands as you, so they are imported only when you allow them, the
same way as for a committed `.cipi.toml`:

- For one project, the process trust dialog lists every command before anything is written.
- For a bulk import, one **Allow these processes** switch (off by default) covers the sites that
  declare them. The CLI asks once, and defaults to no.
- `cipi-local migrate --yes` never allows processes; the rest of each site is still imported.

Commands such as Lerd's `custom_workers` and EnvKit's `processes` are copied as written. None of
them runs until you approve it through the process trust prompt.

## See also

- [Clean your Mac first](https://cipi.sh/docs/desktop-clean-mac) - stop the other tool and hand Cipi the ports
- [Project File](project-file.md) - what `.cipi.toml` holds and how it stays in sync
- [Sites](sites.md) - parked and linked sites
- [`cipi-local init`](../cli/init.md) and [`cipi-local migrate`](../cli/sites.md#cipi-local-migrate)
