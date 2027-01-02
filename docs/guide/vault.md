# The vault

The vault keeps passwords, tokens, notes, one-time codes, SSH connections, databases and SSH keys, together by project. It is one encrypted file on your computer, and Cipi sends it nowhere.

In the left column, **Passwords** is the vault itself. **SSH** and **Databases** are beside it, each with what it keeps in the vault: you can add a server or a database from there.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/vault-dark.png">
  <img src="../screenshots/vault-light.png" alt="A password in the vault, with two one-time codes">
</picture>

## Keep something

**New item**, then its kind. Every item can have a project, a folder, tags, notes and fields of your own.

| | |
|---|---|
| **Password** | username, password, websites, and its one-time codes |
| **Token** | an API key, with when it expires |
| **Note** | any text worth hiding |
| **SSH connection** | a server to [open a terminal on](ssh.md) |
| **Database** | a server to [query](databases.md) |
| **SSH key** | made here or brought in |

## One-time codes

A password can make the codes of its two-factor sign-in (TOTP). Under **One-time code**, paste the setup key that the site shows with its QR code, or the `otpauth://` link. The code appears at once, so you can finish on the site.

**Add another code** when there is more than one: a second account on the same site, the root user of a cloud, a spare key. Give each a name. They sit under the password with the time they have left, and ⌘⌥C (Ctrl+Alt+C on Linux) copies the first.

Every standard key works: SHA-1, SHA-256 or SHA-512, 6 to 10 digits, any period up to an hour.

The **generator** makes passwords and passphrases. Changing a password keeps the old ones, in case the site did not take the new one.

**Copy** empties the clipboard again after 30 seconds, if the secret is still there. You choose how long.

## In the browsers

An extension fills in the passwords in Chrome, Edge, Brave, Firefox and others, and offers to keep the ones you type: [Passwords in the browsers](passwords-in-browsers.md).

## Projects

A **project** holds what belongs to one job: the passwords, servers and databases of a client, with notes. A connection can be marked as production, staging or development.

You can export one project on its own, to hand it over.

## The lock

Without a master password the vault opens by itself, for whoever uses your account on this computer. Its key is in the macOS Keychain, or in the keyring of your Linux desktop.

**Security** → **Set a master password** changes that. Then:

- Cipi asks for it when it starts, and after the vault locks;
- the vault locks when you have not used Cipi for a while, and when the computer sleeps or its screen locks;
- a copy of the file is useless without the password.

> **If you forget the master password, everything in the vault is lost.** Nobody can reset it.

A Linux desktop without a keyring leaves the key in a file beside the vault. Cipi warns you: set a master password.

## Bring things in

**Import & export** → choose a file, or drop it. Cipi recognises where it comes from:

- 1Password (`.1pux`, CSV), Bitwarden and Vaultwarden (JSON, CSV)
- LastPass, KeePass, KeePassXC, Dashlane, Proton Pass and NordPass
- Chrome, Edge, Brave, Safari and Firefox
- any other CSV, where you say what each column is
- `~/.ssh/config`, for SSH connections
- a Cipi backup

One-time codes come along, also when an item has several.

A server with Cipi brings in its own connections and passwords with a [Cipi link](cipi-links.md).

You see what is new, what changed and what you already have before anything is saved.

Exports of other password managers are plain text. Delete the file once it is in; Cipi reminds you.

## Take things out

- **A backup** is encrypted with a password you choose for it. Keep one somewhere else: there is no other copy.
- **CSV and JSON** can be read by anyone who gets the file. They are for moving to another program. In a CSV the first one-time code has its own column, and the others are fields with an `otpauth://` link.

## How it is encrypted

XChaCha20-Poly1305, with a random key. A master password locks that key through Argon2id. The code is in [`crates/cipi-vault`](../../crates/cipi-vault).
