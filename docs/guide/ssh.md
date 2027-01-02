# SSH and files

**SSH**, in the left column, keeps your servers, opens a terminal on them, and moves files to and from them. It does not need the `ssh` command, or anything installed on the server.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/terminal-dark.png">
  <img src="../screenshots/terminal-light.png" alt="A terminal open on a production server">
</picture>

## Add a server

**New connection**, then the host. You can paste a whole command, such as `ssh -p 2222 deploy@web.example.com`, and the fields fill in.

To go somewhere once, type its address in the search box of the list and press Enter. Its tab has **Save to the vault**, in case you come back.

A server with Cipi can give you its connection in a [Cipi link](cipi-links.md): **Paste a Cipi link**.

Servers you have in `~/.ssh/config` come in from **Import**, with their ports, users, keys and jump hosts.

### How it signs in

| | |
|---|---|
| **SSH agent or ~/.ssh** | the keys of your SSH agent, then the ones in `~/.ssh`, then a password it asks you for |
| **Password** | from the vault, or asked each time if you leave it empty |
| **Key in the vault** | made here or imported, never written to the disk |
| **Key file** | a file of yours, which stays where it is |

When the server asks for something else, a code for instance, Cipi shows you the question.

A server that is only reachable through another one takes a **jump host**: another connection of the vault.

## The first time

A server shows its key, and Cipi shows you its fingerprint before it sends anything. Compare it with what the server's own console says: the command to run there is under the fingerprint.

If a server you know shows another key, Cipi stops. It is a reinstalled server, or somebody between you and it. Servers already in your `~/.ssh/known_hosts` are trusted from the start; Cipi reads that file and never changes it.

## The terminal

Each server opens in a tab, which stays connected while you work elsewhere in Cipi. The sidebar lists every connection by project, with its name and address, and the open ones on top.

- A tab has the name you gave the connection. A second one on the same server gets a number.
- Split it to the right or down, up to four terminals over one connection.
- **Snippets** are commands you keep, for every server or for one.
- Pasting several lines on a server marked **Production** asks first.
- If the connection drops, what was on the screen stays, and **Reconnect** picks it up again.

When the vault locks, connections stay open behind the lock.

## Files

**Files** browses the server over SFTP. Drop files on it to upload them, or download what you select. A text file opens in an editor: saving writes it back, and if it changed on the server in the meantime you decide which to keep.

You can also make, rename and delete files and folders, change their permissions, and open a terminal where you are.

## Keys

**Keys** makes Ed25519, RSA and ECDSA keys, and imports the ones you have. **Install on a server** adds the public half to `~/.ssh/authorized_keys` there, so that server stops asking for a password.

## Databases behind a server

A database that listens only on its server can go [through one of these connections](databases.md).
