# Packages

`cipi-local packages` puts the packages of the Cipi suites into your sites: Larapilot, Partitura, Checkpoint, the Cipi agent and the others. The [guide](../guide/suite.md) says what each does.

| Command | Description |
| --- | --- |
| `cipi-local packages list [SITE]` | The packages each site can take, and the version of those it has. |
| `cipi-local packages install <PACKAGE> [SITE]` | Install a package and set it up. |
| `cipi-local packages update <PACKAGE> [SITE]` | Update it to the latest version `composer.json` allows. |
| `cipi-local packages remove <PACKAGE> [SITE]` | Remove it. The files its setup wrote stay. |
| `cipi-local packages run <PACKAGE> <COMMAND> [SITE]` | Run one of its commands. |

Without `SITE`, `install`, `update`, `remove` and `run` act on the site of the folder you are in.

`<PACKAGE>` is one of `larapilot`, `partitura`, `checkpoint`, `cipi-agent`, `cipi-cache`, `cipi-sdk`, `boogle-client`, `checkin-client` and `cache-wp`. Other packages stay with Composer: [`cipi-local exec composer`](exec.md) runs it on the PHP of the site.

## What your sites have

```sh
cipi-local packages list
```

```text
blog
  larapilot       6.2.1; commands: doctor
  checkpoint      1.3.1; commands: scan
  cipi-agent      2.1.1; commands: status, yml
  cipi-cache      not installed
  cipi-sdk        not installed
  boogle-client   not installed
  checkin-client  not installed

shop
  partitura       1.0.1; commands: doctor
  cipi-cache      not installed
  cipi-sdk        1.26; set in .env: CIPI_BASE_URL, CIPI_TOKEN
```

A site shows the packages it is for: `blog` is a Laravel app, `shop` a Symfony one.

## Install, update, remove, run

```sh
cd ~/Sites/blog
cipi-local packages install larapilot
cipi-local packages run larapilot doctor
cipi-local packages update larapilot
```

The output of Composer and of the package comes as it runs. **Ctrl-C** cancels, and Composer may then have written part of its files. The command ends with the result of what it ran, so a failed `run` is a failed command.

One package at a time changes in a site. A second request says to wait.
