# Toolbox

The **Toolbox** area holds the small tools a developer otherwise looks for on the web: checks of a site and of a project, and things to convert, generate and try.

They run on your computer. Under its title each tool says what it sends and to whom, and most send nothing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/toolbox-dark.png">
  <img src="../screenshots/toolbox-light.png" alt="The check of a page: points for security, speed, search, accessibility and privacy, and what to fix">
</picture>

**⌘K** (`Ctrl+K`) opens a tool by its name, or by a word such as `base64` or `whois`.

## Check a site

**Site check** reads a page as a browser would and says what to fix, the most urgent first:

- **Security**: the headers, the cookies, the certificate, and files that should not be public, such as `.env` and `.git`.
- **Speed**: the first byte, compression, caching, what the page loads before it shows.
- **Search and sharing**: title, description, headings, `robots.txt`, the picture of a shared link.
- **Accessibility**: images without a text, fields without a label, the language of the page.
- **Privacy**: who else the page talks to, and what it sets before it asks.

It works on a public address and on your `.test` sites. On a local site it leaves out what only a published server adds. From a site in **Local**, **⋯ → Check the page** opens it there.

**Copy the report** gives it as Markdown, for an issue or for a colleague.

> The check reads the HTML the server sends, and does not run the page's JavaScript.

## Check a project

**Project check** looks at a folder. From a site, **⋯ → Check the project**.

- **Packages**: those of `composer.lock` and `package-lock.json` with a known vulnerability, and the version that fixes it.
- **Versions**: until when your PHP, Laravel, Symfony, Vue and the others are supported.
- **Environment file**: names that are in `.env.example` and not in `.env`, and the other way round; and whether Git would publish your `.env`.

Only the names in your `.env` are read, never what they hold. The names and versions of public packages go to [osv.dev](https://osv.dev), and the names of the frameworks to [endoflife.date](https://endoflife.date). Packages from a private place are left out.

## Domains, certificates, requests, ports

- **Domain and mail**: the DNS records, whether SPF, DKIM and DMARC protect your mail, who registered the name and until when.
- **Certificate**: who signed it, for which names, until when, and whether a browser accepts it.
- **Request**: any method, headers and body, with the redirects and the times. Paste a `curl` command in the address and it fills the form. Your `.test` sites answer over HTTPS too.
- **Ports**: which program holds a port of this computer, and whether a port of another one is open.

## Convert, generate, try

| Tool | What it does |
|---|---|
| **Encode and decode** | Base64, URL, HTML, hexadecimal, Unicode escapes |
| **JSON and PHP** | JSON made tidy, and turned into a PHP array or back |
| **cURL to Laravel** | A `curl` command as a call of the `Http` facade |
| **Dates** | Timestamps and dates in the forms of a database, of HTTP and of ISO 8601 |
| **Text** | `camelCase`, `snake_case`, slugs as Laravel makes them; lines to sort and count |
| **Compare** | Two texts, line by line |
| **Keys and ids** | `APP_KEY`, secrets, passwords, UUID and ULID |
| **Hashes** | MD5, SHA and HMAC, and whether one matches the signature of a webhook |
| **Password hash** | What `Hash::make()` stores, and whether a password matches it |
| **QR code** | Of an address, a text or a Wi-Fi network |
| **Cron** | What a line means, when it runs next, and how Laravel writes it |
| **Regular expressions** | Matches, groups and what is left after replacing |
| **Token** | What a JWT says, and whether a secret signed it |
| **Address** | The parts of a URL, and its parameters to edit |
| **Permissions** | `755` and `rwxr-xr-x`, and what is right for a site |

What you type stays while the window is open, so you can go and come back. Passwords, secrets and tokens are forgotten as soon as you leave the page. Nothing is written to disk.
