# The page of a site

Everything about one site without leaving Cipi: its code, its settings, what is online, its security, and a wizard that gets it running.

Open it from **Local › Sites**: **Code** and **Terminal** on a site go to its page, and so does **Set up with the wizard**. <kbd>⌘K</kbd> (`Ctrl+K`) and the name of a site opens it from anywhere.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/site-code-dark.png">
  <img src="../screenshots/site-code-light.png" alt="The code of a site, with the assistant beside it and a terminal below">
</picture>

| Tab | What is in it |
|---|---|
| **Set up** | the [wizard](#set-up-with-the-wizard) |
| **Brief** | [what it should become](brief.md) |
| **Tasks** | its [board](tasks.md) |
| **Docs** | [how it works](docs.md) |
| **Code** | the files, the [editor](code-editor.md), terminals and an [assistant](#the-assistant) |
| **Database** | [its database](#the-database-of-the-site), with everything [Databases](databases.md) has |
| **.env** | [its configuration](#the-env-file). In WordPress it is **wp-config** |
| **API** | the [APIs](api.md) found in it, and its collections |
| **Security** | the [problems found](security.md) in it |
| **Online** | [what the server has](#what-is-online), and its database brought here |
| **Settings** | [PHP, domains, processes and MCP servers](#the-settings-of-the-site) |

Above the tabs is the way back: **Local** opens the menu of its pages, **Sites** is the list, and the name of the site goes to another one, on the same tab. The column of Local is not here, so all the width is for the work.

## Set up with the wizard

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/site-setup-dark.png">
  <img src="../screenshots/site-setup-light.png" alt="The wizard: what a Laravel site is missing, each step with its tick">
</picture>

It looks at the files, the settings and the services of this computer, and lists what is missing. Untick what you do not want, and **Set it up** does the rest, one step at a time.

- **Laravel**: Composer packages, `.env` and its key, HTTPS, the database with its tables and its example data, mail, Redis, the queue worker, the scheduled tasks, Reverb, and the front end.
- **WordPress**: HTTPS, the database, `wp-config.php`, the installation with the login you choose, the address left by a copy of the real site, mail, and the scheduled tasks.
- **The others**: packages, database and HTTPS.

Mail goes to [the mail catcher](mail.md), so nothing reaches a customer. The worker and the scheduled tasks become [site processes](site-processes.md), which run whenever Cipi does.

A step that fails stops only the steps that need it, and says why. Do it again as often as you like: what is done already is left alone. A database on another computer is never changed.

## The code

- The **files**, with what Git says of each one. Right-click for the rest: new, rename, move to the trash, **Terminal here**, **Edit the image**.
- **Tabs** keep what you have not saved, also if you close Cipi.
- <kbd>⌘P</kbd> goes to a file, and `:20` after its name to a line. <kbd>⇧⌘F</kbd> searches and replaces in every file.
- <kbd>⌘</kbd> click on a class goes to its file. Where it is used, what inherits from it, renaming it everywhere and the keys of VS Code are in [the code editor](code-editor.md).
- **Saving** PHP checks it, and a mistake is marked at its line. Go is laid out as well, and [the other languages if you want](code-editor.md#lay-out-the-code).
- If something else changed the file in the meantime, you see both versions and choose.
- **Changes** compares with the last commit. **Review and commit** continues in [Git](git.md).

**Terminals** open in the folder of the site, with its versions of PHP and Node. **Run** has the usual commands of its framework, and the scripts of `composer.json` and `package.json`.

**Open in …**, above the file, opens it [in your own editor](code-editor.md#open-in-your-ide), at the same line.

## The database of the site

**Database** opens the one its settings name: `.env`, `wp-config.php`, or a file of SQLite. Tables, queries, [the diagram](databases.md#see-how-the-tables-are-tied), import and export are those of [Databases](databases.md), and the tabs you open here are only of this site.

- The name at the top left opens another one in the same place: the Redis of the site, a service of this computer, or a connection you saved.
- A service that is stopped starts from here. A database that is missing is made from here, or by [the wizard](#set-up-with-the-wizard) with its tables.
- **More › Open in Databases** goes to the same place in the other area.

## The .env file

The values of `.env` by group, with the secret ones hidden until you ask. Above them is what does not fit how the site is served: an `APP_URL` with another address, a database that does not run, the port of another mail catcher. Each one has a button that corrects it.

It also says what `.env.example` has and your file does not, and when Laravel is using a cached copy of its settings. **The file as text** is there for whoever prefers it. In WordPress, the same page changes the constants of `wp-config.php`.

## The assistant

**Claude Code**, **Codex** and **Cursor**, as their makers ship them, working on the files of this site.

Sign in with the subscription you already pay for, or add an API key: it is kept in the keychain of this computer. **This computer** uses a [model that runs here](local-models.md), for Claude Code and Codex. You can have more accounts of the same one, for example yours and the one of your company. If an assistant is not installed, Cipi installs it.

| | |
|---|---|
| **Plan** | reads and proposes, and changes nothing |
| **Ask first** | asks before each change and each command |
| **Edit** | changes files on its own, and asks before commands |
| **Autopilot** | goes to the end |

Not all of them can stop to ask. Cipi says so where you choose: with Codex, for example, *Edit* and *Autopilot* work in the folder of the site only, and *Autopilot* may also use the network.

Write `@` for a file, paste a picture, or select some code and send it. Every change shows its diff, and **Undo** puts the files back as they were before a message. How they were is kept apart from your repository.

> What you write, and the files the assistant reads, go to the company that makes it, with your account. With a [model on your computer](local-models.md) they go nowhere.

It reads the [brief](brief.md) and the [docs](docs.md) of the site by itself. [MCP servers](mcp-servers.md) give it more to work with, like your error tracker or a browser: **⋯ › MCP servers** in the conversation. For something that touches more than one project there is the [AI Agent](ai-agent.md).

## What is online

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/site-online-dark.png">
  <img src="../screenshots/site-online-light.png" alt="What is online of a site, compared with what is here, and its database">
</picture>

For a site that is also on one of [your servers](servers.md), or that you would like to put there:

- **where the code is**: here, on the remote and on the server, with the commits that are missing in each place;
- **the one thing to do next**, with its button: commit, push, pull or deploy;
- **what differs**: the version of PHP, and the names of the settings that are in one place only. Their values are not shown;
- for a site that is not online yet, **the steps to get there**, one after the other.

Cipi recognises the app by its repository. If it cannot, choose it by hand.

### Bring the online database here

**The online database, here** makes a copy through SSH. Nothing changes online.

- **With the people made up**: names, e-mails, phone numbers, addresses and keys become others of the same shape. The same value always becomes the same one, so the relations still hold. You see which columns are changed, and can correct the choice.
- **As it is**, when you need the real data. Delete it when you are done.

What was here is saved first. Then the site is pointed to the copy, and a WordPress gets its local address back.

It takes an [SSH connection](ssh.md) to the server and the password of the database. Cipi finds them when the API token of the server may read the settings of the app; otherwise choose a connection you have.

## The settings of the site

- **PHP and folder**: its PHP and Node, HTTPS, the folder that is served, and **Remove from Cipi**, which leaves the files where they are.
- **Domains**: the names it answers to here, and the headers of its answers.
- **Processes**: [what it needs running](site-processes.md), like Vite or a queue.
- **MCP servers**: [what the assistants can use](mcp-servers.md) in this project only, and which of the ones for every project it does without.

What holds for every site is in **Settings**, at the bottom of the left column.

## See also

- [Sites](sites.md): adding them, domains, PHP versions, groups
- [Security](security.md), [API](api.md) and [Images](images.md), which start from your sites
