# Getting started

Cipi for desktop runs on:

- **macOS 13 or later**, on Apple silicon. There is no build for Intel Macs.
- **Linux**, x86-64 or arm64, with glibc 2.35 or later for the app: Ubuntu 22.04,
  Debian 12, Fedora 42, Arch and newer.

## Install

From the [latest release](https://github.com/cipi-sh/desktop/releases/latest):

| Computer | File |
|---|---|
| Mac, Apple silicon | `Cipi_MacOS_AppleSilicon_v….dmg` |
| Debian and Ubuntu | `Cipi_Linux_x86_64_v….deb` or `Cipi_Linux_Arm64_v….deb` |
| Fedora | `Cipi_Linux_x86_64_v….rpm` or `Cipi_Linux_Arm64_v….rpm` |
| Arch | `Cipi_Linux_x86_64_v….pkg.tar.zst` |

On a Mac, open the `.dmg` and drag **Cipi** to Applications. On Linux, install the
package with your package manager, so that it brings what it needs:

```bash
sudo apt install ./Cipi_Linux_x86_64_v*.deb
```

```bash
sudo dnf install ./Cipi_Linux_x86_64_v*.rpm
```

```bash
sudo pacman -U ./Cipi_Linux_x86_64_v*.pkg.tar.zst
```

For a computer without a screen there is the [headless install](headless.md): the
service and the `cipi-local` command, without the app.

## The first time

Cipi asks what you came for. Each choice stands on its own, and the others stay
one click away.

### Set up this computer

1. **Install.** The background service, the newest PHP
   [with everything](php-versions.md#a-php-that-has-just-come-out) and the terminal
   commands, from one click. The service runs as you, never as root. macOS may ask you to
   allow it in System Settings › General › Login Items.
2. **Projects.** Choose the folder you keep them in: every project inside opens at
   its own address, such as `shop.test`. Nothing is moved or changed.
3. **HTTPS and addresses.** Cipi makes a certificate authority for this computer
   and asks for your password once, to trust it, to send `.test` names to itself
   and to answer on ports 80 and 443. [What each of them does](elevation.md).

You can skip the last two and come back: **Doctor** lists what is missing, with a
button for each.

### Connect a Cipi server

You need its address and an API token. On the server:

```bash
cipi api token create --name=desktop --full-access
```

If the server has no API yet, `cipi api` sets it up. See [Servers](servers.md).

### Open the vault

Choose a password. It encrypts what you keep in the vault, and nobody can recover
it for you. See [Vault](vault.md).

## Your first site

In **Local › Sites**, **New site** creates a Laravel, Symfony, WordPress, CakePHP,
CodeIgniter or Slim project and serves it. **Add existing** serves projects you have: a
folder of them, a single one, or those of [another tool](importing-from-other-tools.md).

**Set up with the wizard**, on the site, does what is missing to make it run: packages,
`.env`, HTTPS, database, mail, queue and scheduled tasks. **Code** opens it in the
[editor](site-page.md), beside an assistant if you use one.

Then, on the site: its PHP version, HTTPS, more [domains](../cli/domains.md), and
**Share** to show it to someone.

## Updates

Cipi tells you when there is a new version, and installs it when you say so.
Every update is signed, and one that does not check out is refused.

<a id="uninstall"></a>

## Uninstall

```bash
sudo cipi-local uninstall
```

It stops the service, takes back what the setup granted (certificate, resolver,
ports) and asks before it deletes your settings and databases. Projects are never
touched, and neither are your servers. See [Uninstall](../cli/uninstall.md).
