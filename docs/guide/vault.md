# The vault

The **Vault** keeps passwords, tokens, notes, one-time codes, SSH connections, databases and SSH keys, together by project. It is one encrypted file on your computer, and Cipi sends it nowhere.

## Keep something

**New item**, then its kind. Every item can have a project, a folder, tags, notes and fields of your own.

| | |
|---|---|
| **Password** | username, password, websites, and the one-time code that goes with it |
| **Token** | an API key, with when it expires |
| **Note** | any text worth hiding |
| **SSH connection** | a server to [open a terminal on](ssh.md) |
| **Database** | a server to [query](databases.md) |
| **SSH key** | made here or brought in |

For a **one-time code**, paste the setup key or the `otpauth://` link behind the QR code.

The **generator** makes passwords and passphrases. Changing a password keeps the old ones, in case the site did not take the new one.

**Copy** empties the clipboard again after 30 seconds, if the secret is still there. You choose how long.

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

You see what is new, what changed and what you already have before anything is saved.

Exports of other password managers are plain text. Delete the file once it is in; Cipi reminds you.

## Take things out

- **A backup** is encrypted with a password you choose for it. Keep one somewhere else: there is no other copy.
- **CSV and JSON** can be read by anyone who gets the file. They are for moving to another program.

## How it is encrypted

XChaCha20-Poly1305, with a random key. A master password locks that key through Argon2id. The code is in [`crates/cipi-vault`](../../crates/cipi-vault).
