# Sites

A directory tree is served in one of two ways: **park** a parent directory so each child folder automatically becomes a `<child>.test` site, or **link** a single directory under an explicit name. See the [Sites guide](../guide/sites.md) for the full model.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local sites` | List every parked or linked site. | `cipi-local sites` |
| `cipi-local park <PATH>` | Park a directory: each of its child directories becomes a `.test` site. | `cipi-local park ~/Sites` |
| `cipi-local unpark <PATH>` | Un-park a directory so its children stop being served. Linked sites are untouched. | `cipi-local unpark ~/Sites` |
| `cipi-local link` | Link the current directory, named after its folder. | `cipi-local link` |
| `cipi-local link <NAME>` | Link the current directory under an explicit name. | `cipi-local link blog` |
| `cipi-local link <PATH>` | Link a directory, named after its folder. | `cipi-local link ~/code/blog` |
| `cipi-local link <NAME> <PATH>` | Link a directory under an explicit name. | `cipi-local link blog ~/code/blog` |
| `cipi-local unlink <NAME>` | Remove a linked site by name. | `cipi-local unlink blog` |
| `cipi-local root <NAME> <PATH>` | Set the served directory (web root) for a site, relative to its folder. | `cipi-local root blog public` |
| `cipi-local root <NAME> --auto` | Reset a site to automatic web-root detection. | `cipi-local root blog --auto` |
| `cipi-local migrate <TOOL>` | Import every site Herd, Valet, Lerd or Flock knows on this machine. | `cipi-local migrate lerd` |

```sh
# Park a folder of projects: every subdirectory is reachable at <name>.test
cipi-local park ~/Sites

# Link one project under a specific name (serves https://blog.test once secured)
cipi-local link blog ~/code/blog

# Link the current project, named after its folder
cd ~/code/blog && cipi-local link

# See everything cipi-local is serving
cipi-local sites
```

`cipi-local sites` prints a table with the columns `NAME`, `KIND` (`parked` or `linked`), `PHP` (the version, followed by ` (default)` when the site follows the global default instead of a pinned version), `SECURE`, `SERVED`, and `DOCROOT`. `SERVED` is the web root relative to the document root (`/` means the project root itself is served). When there are no sites it prints `no sites`. A `DOMAIN` column appears only when at least one site has a customised primary domain or a shadowed apex; each cell holds the site's primary FQDN, or `apex shadowed by <site>` when another site claims its apex, or `-`. Use [`cipi-local domain list`](domains.md) to see the full per-site domain set (including subdomains and wildcards).

When the folder you link, or a project in the folder you park, has settings from Herd, Valet,
Lerd, Flock or EnvKit, `link` and `park` print a hint after succeeding. `link` points to
[`cipi-local init`](init.md#importing-another-tools-settings) in that folder; `park` counts the
projects and also names `cipi-local migrate <tool>` when that tool's setup was found on this machine.
The hint is never printed with `--json`.

<details>
<summary>How site names are validated</summary>

`link`, `unlink`, `secure`, `unsecure`, and `root` validate the name client-side before connecting: a name must be a single valid DNS label. A bad name (e.g. `bad name` or `bad/name`) fails immediately with a usage error and exit code `2`, before any request reaches the daemon.

`link` accepts a single positional argument as either a name or a path: an argument containing a path separator (or `.`/`..`) is treated as a directory, and the site name is derived from its folder name (a trailing public suffix such as `.com` or `.co.uk` dropped, then lowercased, with runs of invalid characters collapsed to a single `-`, so `laravel.com` links as `laravel`); a bare word is always treated as a name, even if a same-named subdirectory happens to exist. With no arguments at all, the current directory is linked and named after its own folder.

</details>

> [!TIP]
> **Web root detection**
>
> Cipi auto-detects the directory each site is served from (e.g. `public/` for Laravel, the project root for WordPress). For a **parked** site it re-detects continuously as the project changes. For a **linked** site detection runs once, when the site is first linked; it isn't re-run automatically afterward. `cipi-local root <name> <path>` pins it explicitly for either kind. `cipi-local root <name> --auto` (or with no path) returns to auto-detection: for a linked site this re-runs the one-shot detection immediately and pins the fresh result; for a parked site it clears the pin and hands the site back to the continuous watched detection. The path must resolve to a directory inside the site's folder. See the [Sites guide](../guide/sites.md#web-root-the-served-directory).

> [!WARNING]
> **About `unpark`**
>
> The daemon stores parked roots by their canonical path and matches `unpark` against that stored string **exactly**. `cipi-local` best-effort canonicalises the path you type (resolving symlinks and relative paths) so it matches. If the directory has been deleted from disk it can't be canonicalised, so pass the exact stored path instead. Run `cipi-local list parked` to see the canonical paths the daemon holds, including empty roots that produce no sites and therefore don't show up in `cipi-local sites`.

## `cipi-local migrate`

```sh
cipi-local migrate herd          # macOS only
cipi-local migrate valet         # macOS only
cipi-local migrate lerd
cipi-local migrate flock --yes   # import without asking
```

Imports every site the tool knows on this machine: parks its parked folders, links its linked
sites, writes each project's settings to a new `.cipi.toml` and applies it, and recreates its
whole-host proxies (with HTTPS when the tool served them securely). The other tool's files are
only read. See [Importing from Other Tools](../guide/importing-from-other-tools.md) for what each
tool's import reads.

It first prints the plan: the parked folders, every site with what happens to it (linked, already
a Cipi site, or served from its parked folder; and whether a `.cipi.toml` is written, or the one
already in the folder is applied), the proxies, any conflict that skips an item, and the settings that
are not imported. Then it asks `Import N site(s), N parked folder(s) and N proxy(ies)?`. When
sites declare processes, it lists their commands and asks `Allow these commands to run?`
(default no); declining still imports the rest without them.

| Flag | Meaning |
| --- | --- |
| `--yes` | Import without asking. Processes are never allowed this way. |

Without a terminal and without `--yes`, it prints the plan and ends with
``Dry run: nothing was changed.``. With `--json`, the plan is printed as one JSON object, or, with
`--yes`, the job's result as for [`cipi-local init`](init.md#json-output). While the import runs, each
line is printed as it happens, with `warning:` for a skipped item such as a name another site
already uses.

| Code | Meaning |
| --- | --- |
| `0` | Imported (warnings included), or a dry run. |
| `1` | An item failed, the plan was declined, or the daemon refused the import. |
| `69` | The daemon isn't running. |
| `74` | Another transport or I/O failure. |
