# Your servers

The **Servers** area manages every server that runs [Cipi](https://cipi.sh): its apps, databases, certificates, backups and the machine itself. It does what [cipi/gui](https://github.com/cipi-sh/gui) does in a browser, without a panel to host.

It talks to the [Cipi API](https://github.com/cipi-sh/api) of each server, over HTTPS, from your computer. Nothing sits in between, and the local environment does not have to be running.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/server-app-dark.png">
  <img src="../screenshots/server-app-light.png" alt="The deploys of an app on a server, with who started each one">
</picture>

## Connect a server

1. On the server, turn the API on if it is not: `sudo cipi api panel.example.com`.
2. Make a token, which is shown once:

   ```bash
   sudo cipi api token create --name=desktop --full-access
   ```

3. In Cipi, **Servers** → **Connect a server**. Enter the address and the token, and a name.

Cipi asks the server how it is before it saves anything, so a wrong address or token shows up right there.

- **Production** marks the server wherever it appears, so you notice before you change it.
- **A narrower token** works too. What it may not do answers *Forbidden* when you try it.
- **Behind Cloudflare Access**, open that section of the form and enter a service token.
- **Have a [Cipi link](cipi-links.md) of the server**, made with `--api`? **Paste a link** adds it with its token, and its SSH and databases with it.
- **Already using `cipi-cli`?** **Import from cipi-cli** brings its servers in. The two share names and tokens.

The address must be `https://`, with a certificate your computer trusts. Only an API on this same computer may use `http://`.

Tokens are kept in the macOS Keychain, or in the keyring of your Linux desktop. Where there is no keyring they are in a file only your user can open, and the form says so.

## The fleet

**Fleet** is every server at a glance: what answers, how full it is, which Cipi it runs, and what needs you. It asks again every 30 seconds while the page is open.

A **paused** server is not asked anything until you resume it. **Remove** forgets the server and its token here, and changes nothing on the server.

## Inside a server

Pick a server in the sidebar, or type its name in the palette (⌘K / Ctrl+K).

| | |
|---|---|
| **Overview, Apps, Databases** | what runs on it |
| **Health** | the history of CPU, memory and disk, heartbeats, and where alerts go |
| **Web** | traffic, the wildcard domain, balancers, WordPress across apps |
| **Stack** | PHP, Node, Rust and Go, database engines, services, Docker, mail, storage |
| **Security** | firewall, protection, certificates, who gets in, the audit trail |
| **Operations** | backups, moving apps to another server, updates, AWS and Lambda |

Long work, like a deploy or an update, runs on the server as a job. **Jobs** at the bottom of the sidebar follows it wherever you go in the app, and a notice tells you how it ended.

## An app

An app has its own menu. Its pages depend on what the app is: Octane shows for a Laravel app that uses it, Artisan for Laravel, plugins for WordPress.

- **Deploy** builds a release and switches to it when it is ready; the live one keeps answering until then. The history says who started each deploy and from which commit, and has its output. **Roll back** returns to the release before.
- **Deploy on push** shows the webhook to give your Git provider.
- **Previews** put a branch online at an address of its own.
- **Environment** edits `.env` as a list or as text. Secrets stay hidden until you ask.
- **Logs** follows the app's, PHP's and nginx's logs live.
- **Artisan** and **Commands** run something on the server and show what it prints.

- **Access** opens a terminal or the files of the app over [SSH](ssh.md).

What you delete here is gone from the server. Cipi asks you to type the name first.

## Passwords a server says once

When you create an app or a database, the server shows its passwords once. **Save to the vault** keeps them in [the vault](vault.md) as connections that open: the app's SSH user, and its [database](databases.md) through that same SSH connection. If the vault is locked, its master password is asked right there. Save again after changing a password, and the item gets the new one.

## From a project on your computer

Cipi knows which of your repositories an app is built from:

- the page of a **local site** lists the apps that run it, and whether they are behind;
- the **Servers** tab of a [repository](git.md) shows the same for each branch, and reviews the commits a deploy would bring.

## What needs the server's terminal

The API leaves some things out on purpose. Cipi then shows the command to run over SSH, for instance to delete a database.

## If a server does not answer

- **The token is refused**: it was revoked, or belongs to another server. **Edit** the server and paste a new one.
- **The certificate is not valid**: renew it on the server. Cipi does not offer to ignore it.
- **A page needs a newer Cipi**: run `sudo cipi self-update` on the server.
