# Databases

**Databases**, in the left column, is a client for MySQL, MariaDB, PostgreSQL, SQLite and Redis or Valkey: the ones on your servers, and the ones on your computer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/database-dark.png">
  <img src="../screenshots/database-light.png" alt="A table of a remote database, open through SSH">
</picture>

## Connect

The databases of [Local](services.md) are at the top of the list, ready to open. The one of a site is also in [its page](site-page.md#the-database-of-the-site). **Browse data** in **Services** opens them too, even while the vault is locked. For the others, **New connection**.

The databases of a server with Cipi, or of one of its apps, come in with a [Cipi link](cipi-links.md), SSH included.

Paste a connection URL, or the `.env` of a Laravel project, and the form fills itself. **Test connection** goes one step at a time (find the server, connect, encrypt, sign in), so you see where it stops and what to do.

- **Way there** goes through one of your [SSH connections](ssh.md), for a server that is not open to the internet. The host is then the one that server sees, usually `127.0.0.1`. If the server asks for a password or a code when you sign in, open it in SSH and leave it open: the database uses that same connection.
- **Encryption** is used when the server offers it. *Always, verified* also checks the certificate.
- **Read-only** lets you look, search and export. Whatever would change something is refused.
- Mark the **environment**. On a production connection every change asks first, and says where it is about to happen.

A connection is an item of [the vault](vault.md), password included. The password goes from there to the server, and is never shown unless you edit the connection.

## Look at a table, and change it

One click looks at a table, a double click keeps its tab. Tabs stay open while you are elsewhere in Cipi, and come back the next time.

- Click a column to sort. **Filter** takes conditions, or a piece of SQL.
- Double-click a cell to edit it, or just type. <kbd>Delete</kbd> on a row marks it for deletion.
- Nothing is saved until **Review and save**, which shows the SQL. Either all of it is saved, or nothing is.
- <kbd>Space</kbd> opens the whole row, for long texts and JSON.
- Right-click to copy as CSV, JSON, `INSERT` or a Markdown table, or to follow a foreign key.

**Structure** shows and changes columns, indexes and foreign keys. Every change is shown as SQL first.

## See how the tables are tied

**Diagram**, beside **Tables**, draws the tables of the database with their columns, and a line for each foreign key: the crow's foot is on the side that can be many, the circle where there may be none. On a table, **Diagram** beside **Structure** draws that one and those around it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/diagram-dark.png">
  <img src="../screenshots/diagram-light.png" alt="The diagram of a database: its tables, their columns and what ties them">
</picture>

Many databases do not declare what ties their tables. Cipi then goes by the names, as `user_id` for `users`, and by what is known of WordPress. Those lines are dashed, and a switch hides them.

- Drag to move, and scroll with <kbd>⌘</kbd> or with two fingers to zoom. <kbd>+</kbd>, <kbd>-</kbd> and <kbd>0</kbd> (all of it) do it from the keyboard. The map in the corner says where you are.
- Click a table to see only what it is tied to. Double-click it for its structure.
- Drag a table to put it where you like: it stays there the next time. **Arrange again** starts over.
- **Table or column** finds them, and **Only these** leaves out the others. The menu beside it chooses the tables one by one, and whether views and tables tied to nothing are drawn. **Columns**, **Keys** and **Names** say how much of each.
- **Export** writes a PNG, an SVG, a PDF, or the text of Mermaid and DBML. **Copy as Mermaid** is for a README, or for a page of [Docs](docs.md).
- **Print** puts it on one sheet, or large on more sheets to join.

What is exported and printed is what you chose to see.

## Write SQL

**New query** completes the names of your tables and columns.

| | |
|---|---|
| <kbd>⌘</kbd> <kbd>↵</kbd> | runs the statement at the cursor, or what is selected |
| <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>↵</kbd> | runs everything, with a result for each statement |
| <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>T</kbd> | brings back the last tab you closed |

On Linux, use <kbd>Ctrl</kbd> in place of <kbd>⌘</kbd>.

**Stop** ends a slow statement on the server too. The arrow beside **Run** has **Explain**, which says how the server would run it. **Save** keeps a query in the vault, for this connection or for all of them.

A statement that takes something away for good, such as `DROP` or a `DELETE` without `WHERE`, asks before it runs.

> **History** and the text of open tabs are kept on this computer, and not encrypted. Statements that set a password are left out of the history.

## Redis

Search keys by name or pattern, and read each one in the shape of its type. You can create, edit, rename and delete keys, and choose when they expire. **Console** takes any command. **Server** says how much memory is used and how often a key is found.

## Take data in and out

- **Export** a table or a result as CSV, JSON or SQL, or a whole database as `.sql` or `.sql.gz`.
- **Import** an SQL dump, or a CSV into a table. Cipi first says how the file starts and what it would drop.
- **Copy to another database** sends tables from one connection to another of the same kind (MySQL and MariaDB are one).

They go on while you do something else.

To bring the database of a site that is online to this computer, with the people in it made up, use [the **Online** tab of the site](site-page.md#bring-the-online-database-here).
