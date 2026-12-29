# Coverage

`cipi-local coverage` runs the PHP of the folder you are in with the bundled
[pcov](../guide/code-coverage.md) line-coverage driver enabled, then forwards
everything after the `coverage` subcommand verbatim to PHP. It is the discoverable
front door to the `phpcover` shim - the same coverage mechanism, but reachable
from `cipi-local --help` without the shim directory on your `PATH`.

Like `elevate`/`path`, it does **not** map to an IPC request: it `exec`s PHP
directly in your terminal (inheriting your stdin/stdout/stderr, arguments, and
exit code) rather than asking the daemon to do anything. (Attempting to route it
over IPC is an explicit usage error.)

```sh
cipi-local coverage [ARGS...]
```

| Command | Description |
| --- | --- |
| `cipi-local coverage [ARGS...]` | Run PHP with pcov enabled, in the version `php` runs here, passing `ARGS` to PHP. |

```sh
cipi-local coverage artisan test --coverage         # Laravel / Pest / PHPUnit
cipi-local coverage vendor/bin/phpunit --coverage-text
cipi-local coverage -r 'var_dump(extension_loaded("pcov"));'   # prints bool(true)
```

The process exit code is PHP's own, so `cipi-local coverage` composes in CI exactly
like the interpreter it wraps.

> [!TIP]
> **Need Xdebug's coverage driver instead?**
>
> pcov is line coverage only. For path/branch coverage, run your suite under the
> Xdebug debug shim with `XDEBUG_MODE=coverage phpdebug vendor/bin/phpunit
> --path-coverage`. It is slower than pcov; see
> [Debugging with Xdebug](../guide/xdebug.md#code-coverage-with-xdebug) and
> [`cipi-local xdebug`](xdebug.md).

## Pinning a version

`cipi-local coverage` runs the version
[`php` runs where you are](../guide/php-versions.md#which-php-runs-in-your-terminal).
To pin coverage to a specific version, use that version's cover shim
directly instead:

```sh
php8.4cover vendor/bin/pest --coverage
php8.5cover artisan test --coverage
```

## Passthrough behaviour

Everything after the `coverage` subcommand is handed straight to PHP, so flags
belong to your script or test runner, not to `cipi-local`:

- A **leading** `cipi-local coverage --help` (or `-h`) prints `cipi-local`'s own help for the
  command, because `--help` is `cipi-local`'s built-in flag. To forward `--help` to your
  script, put it after the script name: `cipi-local coverage artisan --help`.
- Every other flag - including `--version` and the global `--json` - is passed
  through to PHP. `cipi-local coverage` therefore produces PHP's output, never a JSON
  daemon response, and `--json` has no effect. This is the one command where the
  "`--json` on every command" note in the [overview](README.md) does not apply.

## Environment

The three coverage front doors - `cipi-local coverage`, `phpcover` and
`php<version>cover` - set `CIPI_COVER=1` in the environment of the PHP process
they `exec`, and every process it spawns inherits it.

| Variable | Value | Effect |
| --- | --- | --- |
| `CIPI_COVER` | `1` | The plain `php` / `php<version>` shims load pcov for the version **they** resolve, instead of the clean per-version ini. |
| `CIPI_COVER` | unset, empty, `0`, anything else | No effect - the plain shims behave normally. |

Only the literal value `1` enables coverage; the reading is deliberately narrow
so a stray value can't silently instrument every PHP run. Set it yourself for
test runners that spawn their own PHP processes rather than running under a
cover shim:

```sh
CIPI_COVER=1 vendor/bin/phpunit-watcher watch
```

If pcov isn't available for the version a plain shim resolves - a legacy version,
or a build not fetched yet - the shim prints a one-line notice on stderr and
**runs the command normally, without coverage**. It does not fail. Only the
`php` / `php<version>` shims honour the variable: the `wp`, `composer` and
`laravel` shims and `cipi-local exec` set their own `PHPRC` regardless. See
[Code Coverage · Enabling coverage with `CIPI_COVER`](../guide/code-coverage.md#enabling-coverage-with-cipi_cover).

## Failure modes

These apply to the coverage front doors - `cipi-local coverage` and the `phpcover` /
`php<version>cover` shims - which fail rather than run without coverage. They do
**not** describe the `CIPI_COVER` path above, where a plain shim falls back to a
normal run instead.

- If the resolved version has no published pcov build for your OS and
  architecture yet, as [PHP 8.6](../guide/php-versions.md#a-php-that-has-just-come-out),
  `cipi-local coverage` reports that pcov isn't installed for that
  version rather than running without coverage. The background fetch is
  best-effort and never blocks a PHP install.
- **No legacy support.** pcov is not built for [legacy PHP versions](../guide/php-versions.md#legacy-php-versions)
  (7.4 / 8.0 / 8.1, PHP < 8.2). `cipi-local coverage`, `phpcover`, and the versioned
  `php7.4cover` / `php8.0cover` / `php8.1cover` shims all error on a legacy
  version rather than run.
- **Unix only.** Coverage is available on macOS and Linux; it is not generated on
  other platforms.

## See also

- [Code Coverage guide](../guide/code-coverage.md) - how pcov is bundled and how the cover shims work.
- [PHP](php.md) - installing versions and choosing the one a folder or a terminal runs.
- [Xdebug](xdebug.md) - the `phpdebug` shim, for Xdebug-based coverage.
