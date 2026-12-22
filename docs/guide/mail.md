# Mail Capture

Cipi ships a built-in **mail-capture SMTP server** - a local sink that catches
every email your apps "send" and keeps it for you to inspect, Herd-style. Point
your app's mailer at it and password resets, order confirmations, and queued
notifications land in Cipi instead of a real inbox. Nothing is ever relayed:
**captured mail never leaves your machine**.

It's the local-dev counterpart to Mailpit / MailHog / Mailtrap, except there's
nothing to install or run - it's part of the [`cipid` daemon](daemon.md) that
already runs your sites, PHP, HTTPS, and DNS.

## In the desktop app

The [desktop app](desktop-app.md) surfaces mail capture on its own **Mail** page
in the sidebar. It's the richest way to drive
capture and read what's been caught.

- The page is the **inbox**: the captured messages on the left (unread ones
  marked with a dot and counted beside **Inbox**) and the open message on the
  right. In a narrow window the list becomes a table and a message opens in a
  drawer.
- The toolbar shows the **capture status**: **Capturing on 2525** when the
  listener is up, **Port 2525 in use** when capture is on but the port was busy
  at startup, or **Capture off**. Right after you toggle capture it reads
  **Restart Cipi to apply** until the daemon restarts.
- **Setup** holds the **Capture outgoing mail** switch, the SMTP address with a
  **Change port** link to Settings ▸ Application Ports (both changes take
  effect on the next daemon restart), and the Laravel `.env` mail keys
  (`MAIL_HOST`, `MAIL_PORT`, …) ready to copy, with an editable From name and
  address.
- **All apps** filters the inbox to one sending app (the sender's display name,
  else the site that sent it, else the address), and the trash button clears
  every captured message.
- The pop-out button opens the separate **Mails** window with the same inbox and
  reader, so you can keep captured mail next to your editor and browser.

In a narrow window the inbox becomes a table with the sending app, recipient
and time, and a message opens in a drawer over it:

Captured mail is tracked as **read or unread**. New messages count toward an
unread badge that shows in three places: a pill on the sidebar **Mail** item
(click it to open the Mails window), an orange dot on the tray icon, and a
**Mail (N)** label in the tray menu. Clicking a message marks it read, and unread
messages are highlighted in the list - the message auto-selected on open stays
unread until you click it - so the badge always reflects what you haven't looked
at yet.

## From the command line

```sh
# Mail capture is already on (loopback SMTP on 127.0.0.1:2525).
# Point your app's mailer at it, send a mail, then:

cipi-local mail list          # newest-first table of captured emails
cipi-local mail show 000003   # one email's headers + body
cipi-local mail clear         # delete everything captured so far
```

## On by default

Mail capture is **enabled by default**. The daemon binds a tiny SMTP listener on
`127.0.0.1:2525` (the `DEFAULT_MAIL_PORT`) at startup - no setup, no elevation, no
`.test` resolution required. It speaks just enough SMTP for a dev mailer (`EHLO`,
`MAIL FROM`, `RCPT TO`, `DATA`, `QUIT`); there is **no AUTH and no TLS**, and every
recipient is accepted.

> [!NOTE]
> **Local only, never relayed**
>
> The server is a *sink*, not a relay. A captured message is written to disk and
> surfaced for inspection - it is never forwarded to a real mail server, so you can
> exercise your app's email flows with zero risk of a stray message reaching a real
> person.

> [!TIP]
> **Bind failure is non-fatal**
>
> If port `2525` is already in use (another capture tool, say), the daemon logs a
> warning and runs with capture *not listening* - your sites are never taken down by
> a busy mail port. `cipi-local status` reports whether the listener actually bound.

## Pointing an app at Cipi

Configure your app's mailer to talk plain SMTP to `127.0.0.1:2525` with no
authentication and no encryption. For a Laravel app, that's a four-line change to
`.env`:

```ini
MAIL_MAILER=smtp
MAIL_HOST=127.0.0.1
MAIL_PORT=2525
MAIL_ENCRYPTION=null
# No MAIL_USERNAME / MAIL_PASSWORD - the capture server has no auth.
```

Send a mail (a password reset, `php artisan tinker` + `Mail::raw(...)`, a queued
job) and it's captured immediately. Any framework or language works the same way -
anything that can send SMTP to a loopback port with no auth and no TLS.

> [!WARNING]
> **Don't point production at it**
>
> This is a development convenience with no authentication and no transport
> security. It binds loopback only and is not meant to be reachable from a network.
> Keep these settings to your local `.env`.

## Reading captured mail from the CLI

Three subcommands cover the common loop. See the
[Mail CLI reference](../cli/mail.md) for the precise output shapes.

```sh
cipi-local mail list
# ID      FROM                        SUBJECT
# 000003  Example <hi@example.com>    Password Reset
# 000002  shop@acme.test              Your order shipped
# 000001  no-reply@acme.test          Welcome
```

`cipi-local mail list` prints a newest-first table of `ID`, `FROM`, and `SUBJECT`. Pass
an id to `cipi-local mail show` to read one message:

```sh
cipi-local mail show 000003
# From:    Example <hi@example.com>
# To:      you@app.test
# Subject: Password Reset
#
# Your OTP is 416063.
```

`show` prints the headers and the **text body**. A message that carries only an
HTML body (no plain-text part) shows a short note pointing you at the GUI viewer,
which can render it. `cipi-local mail clear` deletes every captured email.

> [!TIP]
> **Machine-readable output**
>
> Like every `cipi-local` command, the mail commands accept the global `--json` flag for
> scripting: `cipi-local mail list --json` emits the captured-email metadata as JSON, and
> `cipi-local mail show <id> --json` emits the full decoded message (headers and both
> bodies).

## The viewer

The reader on the [desktop app](desktop-app.md)'s **Mail** page and in the
standalone **Mails** window (opened with the Mail page's pop-out button, the
sidebar unread badge, the tray's **Mail** item or ⇧⌘M) decodes each message for
you: a rendered **HTML** body on the **Preview** tab, the raw HTML source as
text on **HTML**, the plain-text body on **Text** and every header on **Headers**. From the GUI you can read, delete individual
messages, clear everything, open **file attachments**, and follow **http(s) /
mailto / tel** links in both HTML and plain-text bodies (they open in your OS
browser / handler).

The HTML body is sanitized with **DOMPurify** and rendered in a **Shadow DOM**
in the reader (so link clicks work reliably on macOS WKWebView). Openable
`http(s)` / `mailto` / `tel` links are stamped and opened via the OS browser /
handler; in-page `#section` links scroll the message, and any other link does
nothing, so a message can never navigate the app. The message is contained in
its pane: its styles can't position anything over the rest of the window.
Inline images referenced by `cid:` are embedded as `data:` URLs.
Remote images, stylesheets, CSS backgrounds (including `image-set()`) and
table `background` attributes (e.g. a logo served over `https://`) are **blocked
by default** so merely opening a message cannot phone home. Local ones always
load: anything on your Cipi TLD (a logo at `https://shop.test/logo.png`),
`localhost` or a loopback address is served by your own machine. A bar beside the
tabs says what was blocked (for example "1 remote image blocked"); use **Load**
when you want it, and **Hide** to block it again. The **Headers** tab lists those
URLs under **Remote content**.

While **Preview** is open, an **Auto / Light / Dark** control beside the tabs
changes how the message itself is shown, never the app's theme, and is
remembered. **Auto** follows your system; **Light** and **Dark** apply the
message's own light or dark styles. A message without dark styles looks the
same in every mode.

Non-inline attachments appear in a band under the
message header and open with the OS default app; **Delete** removes the open
message after a confirmation. A message whose body can't be read (for example a
missing `.eml` file) still offers **Delete** in the reader.

## Configuration

Mail-capture settings live in your [config file](../configuration.md) under
a `[mail]` table:

```toml
[mail]
enabled = true
port = 2525
```

Both keys default (enabled, port `2525`), so a config written before mail capture
existed still works - and a default install emits no `[mail]` table at all. You
normally don't hand-edit this; drive it through the [desktop app](desktop-app.md),
which keeps the config in sync.

> [!WARNING]
> **Changes apply on the next daemon restart**
>
> Changing the port or toggling capture on/off is saved immediately but takes effect
> on the **next daemon start/restart** - there's no hot rebind. Run
> `cipi-local restart daemon` to apply a change right away.

Captured mail is stored under the daemon's data directory at `<data>/mail`, one
`.eml` file per message plus an `index.json` metadata cache. The store keeps a
bounded number of recent messages (the oldest are evicted past the cap) and is
always available - already-captured mail stays listable and clearable even when
capture is turned off.

## See also

- [Mail CLI reference](../cli/mail.md) - `list`, `show`, `clear` in detail
- [The Desktop App](desktop-app.md) - where the Mail view and Mails viewer live
- [Configuration Reference](../configuration.md) - the `[mail]` table
- [The Daemon](daemon.md) - how `cipid` binds the capture server
- Developer deep-dive: cipi-mail
