# Cipi links

A server that runs [Cipi](https://cipi.sh) can print a link with all you need to reach it, or to reach one of its apps: the SSH connection, the databases and their passwords. Cipi for desktop opens it and keeps what is in it in [the vault](vault.md), ready to use.

It needs Cipi 6.4 on the server.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/cipi-link-dark.png">
  <img src="../screenshots/cipi-link-light.png" alt="What is in the link of a server, before it is saved">
</picture>

## Make one

On the server:

```bash
sudo cipi link server
```

or, for one app:

```bash
sudo cipi link app shop
```

It prints a link, which starts with `cipi://link/`, and under it a code of 25 letters and digits. The link is encrypted, and the code opens it. When you send them to somebody, send them in two different ways: the link in a message, the code by voice.

**A link does not expire.** Who has both has the passwords, until they are changed on the server.

## Open it

Click the link, or paste it: **Paste a Cipi link** is in **SSH**, in **Databases**, in **Servers** (**Paste a link**), in **Passwords** › **Import & export**, and in the palette (⌘K / Ctrl+K). Then enter the code. Pasting everything the server printed fills in both.

Cipi shows what is in it before it saves anything, with the host and the user of each connection:

- **New**: it will be added, in a folder with the name of the server.
- **Yours gets: new password**: you have it already, and the link knows a newer password. Its name, its folder and the rest stay as you left them. A login keeps the old password in its history.
- **Yours is newer than this link**: you changed it after the link was made, so it is left alone unless you tick it.
- **Already here**: nothing to do.

Untick what you do not want. Databases are reached through the SSH connection of the same link, so they need it.

Where the server takes a key instead of a password, choose which: the ones of this computer, one in the vault, or a file. A private key is never in a link.

**Not in the link** lists what the server could not put in it, and why.

## The server in Servers

With `--api` the link of a server also has a token for its [API](servers.md):

```bash
sudo cipi link server --api --expires=2027-06-30
```

After saving, Cipi asks whether to add the server to **Servers**. It does nothing with the token until you say so. If that server is there already, it takes the new token.

## Is it safe to click one?

Any page can have a link to click, so a click does one thing: it opens this window with the link filled in. Nothing is read, saved or connected before you enter the code and confirm what you see. If you did not expect a link, close the window.

The link is opened on your computer, and nobody is asked anything. At the end, Cipi offers to clear the clipboard if the link is still there.

On Linux, clicking works with the packages (`.deb`, `.rpm`, Arch). If the browser does not know what to do with the link, copy it and paste it.

## How it is encrypted

AES-256-GCM, with a key made from the code through HKDF-SHA256. The code has 125 random bits, so it cannot be guessed. The reader is [`link_format.rs`](../../crates/cipi-vault/src/transfer/link_format.rs).
