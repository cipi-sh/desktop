# Coming from Cipi for Mac 2

Cipi 2 can't update itself to version 3, even if it offers to: updates are signed
with a new key, which it doesn't know. Install version 3 in its place:

1. Export your [local databases](#databases), if you want to keep them.
2. Quit Cipi, but don't uninstall it.
3. Download the `.dmg` of the [latest release](https://github.com/cipi-sh/desktop/releases/latest),
   drag **Cipi** to Applications and choose **Replace**.

The first time it opens:

- **Servers** are there already, with their tokens: both versions keep them in the
  Keychain, as profiles shared with [cipi-cli](https://github.com/cipi-sh/cli).
- **Local sites** are offered in the *Projects* step, and on the empty Sites page:
  **Bring them over** adds the same folders and linked sites, with their PHP
  versions and HTTPS. A version of PHP you do not have yet is named, for you to add.
- **The old service is stopped.** Its login item goes, and the setup asks for your
  password once: the new local environment uses other ports, and its own
  certificate authority.

## What is different

- The local environment is new: its own web server in place of nginx, and builds
  of PHP and the databases from [Forjed](https://github.com/forjedio), the authors
  of [Yerd](https://github.com/forjedio/yerd), which it is based on.
- `.cipi.toml` in a project says how it runs here: see the
  [project file](project-file.md).
- The command of the local environment is [`cipi-local`](../cli/README.md).
  `cipi-cli local …` spoke to the old service and no longer finds it; the rest of
  `cipi-cli` works as before.

## Databases

Local databases do not move by themselves. They are intact on your Mac, in
`~/Library/Application Support/Cipi`, and Cipi 3 never writes there.

If you still have version 2, export them first, as you usually do. If you have
version 3 already, start the old server by hand, once. For **MariaDB** (Cipi 2's default):

```bash
cd ~/Library/Application\ Support/Cipi
```

```bash
hdiutil attach -nobrowse -owners on -mountpoint local/data local/data.sparseimage
```

```bash
runtimes/mariadb/11.4/bin/mariadbd --no-defaults --basedir="$PWD/runtimes/mariadb/11.4" --datadir="$PWD/local/data/mariadb" --socket=/tmp/cipi2.sock --skip-networking --lower-case-table-names=0 &
```

Then export each database, `shop` here:

```bash
runtimes/mariadb/11.4/bin/mariadb-dump --no-defaults -S /tmp/cipi2.sock -uroot shop > ~/Desktop/shop.sql
```

Import the file in **Local › Services**, on the page of your MariaDB or MySQL. When
you have them all, stop the old server:

```bash
kill %1
```

For **MySQL** use `mysqld`, `mysqldump` and the folder `mysql/8.4`. For
**PostgreSQL**, run `runtimes/postgresql/16/bin/postgres -D local/data/pgsql -k /tmp -p 5499`
and export with `runtimes/postgresql/16/bin/pg_dump -h /tmp -p 5499 -U postgres shop`.

## Taking the old files away

Once you have what you need, you can delete `local` and `runtimes` in
`~/Library/Application Support/Cipi`. Eject the volume first:

```bash
hdiutil detach ~/Library/Application\ Support/Cipi/local/data
```
