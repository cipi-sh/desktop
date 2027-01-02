# Toolbox

The **Toolbox** area holds the small tools a developer otherwise looks for on the web: checks of a site and of a project, and things to convert, generate and try.

They run on your computer. Under its title each tool says what it sends and to whom, and most send nothing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/toolbox-dark.png">
  <img src="../screenshots/toolbox-light.png" alt="The check of a page: points for security, speed, search, accessibility and privacy, and what to fix">
</picture>

## Find a tool, or paste what you have

The first page is one box and all the tools. Write a word, such as `base64` or `whois`, to search. Or paste what you have in your hands, and it says what it looks like and which tools read it:

| You paste | It offers |
|---|---|
| A JWT | **Token (JWT)** |
| JSON, or a PHP array | **JSON and PHP** |
| A `curl` command | **cURL to Laravel**, **Request** |
| An address, a domain, an e-mail | **Address**, **Site check**, **Request**, **Certificate**, **Domain and mail** |
| A timestamp or a date | **Dates** |
| A line of cron, a pattern such as `/\d+/i` | **Cron**, **Regular expressions** |
| A hash, a UUID, Base64, `%20` and the like | **Hashes**, **Password hash**, **Keys and ids**, **Encode and decode** |
| The path of a folder | **Project check** |
| `755`, `rwxr-xr-x`, `server.example.com:3306` | **Permissions**, **Ports** |

**↑** and **↓** choose, **Enter** opens the tool with your text already in it, **Esc** empties the box. What you paste is read on this computer. It is not kept, and it does not go in the address of the page.

The **star** on a card, or **Pin** on the page of a tool, keeps it at hand: on top of the first page and of the sidebar. The last tools you used are there too. The field on top of the sidebar filters the tools from any page, and **⌘K** (`Ctrl+K`) opens one from anywhere in the app.

On the page of a tool, **Example** fills it with made-up data, **Paste** takes what is in the clipboard, and **Clear** empties it. Every result has its own **Copy**. Where a result leads somewhere, **Next** opens the other tool with it: from a page to its certificate, from a request to the same call for Laravel.

## Check a site

**Site check** reads a page as a browser would and says what to fix, the most urgent first:

- **Security**: the headers, the cookies, the certificate, and files that should not be public, such as `.env` and `.git`.
- **Speed**: the first byte, compression, caching, what the page loads before it shows.
- **Search and sharing**: title, description, headings, `robots.txt`, the picture of a shared link.
- **Accessibility**: images without a text, fields without a label, the language of the page.
- **Privacy**: who else the page talks to, and what it sets before it asks.

Choose one of your sites, or write an address. It works on a public address and on your `.test` sites. On a local site it leaves out what only a published server adds. From a site in **Local**, **⋯ → Check the page** opens it there.

**Copy the report** gives it as Markdown, for an issue or for a colleague.

> The check reads the HTML the server sends, and does not run the page's JavaScript.

## Check a project

**Project check** looks at a folder: one of your sites, or any other. From a site, **⋯ → Check the project**.

- **Packages**: those of `composer.lock` and `package-lock.json` with a known vulnerability, and the version that fixes it.
- **Versions**: until when your PHP, Laravel, Symfony, Vue and the others are supported.
- **Environment file**: names that are in `.env.example` and not in `.env`, and the other way round; and whether Git would publish your `.env`.

Only the names in your `.env` are read, never what they hold. The names and versions of public packages go to [osv.dev](https://osv.dev), and the names of the frameworks to [endoflife.date](https://endoflife.date). Packages from a private place are left out.

## Domains, certificates, requests, ports

- **Domain and mail**: the DNS records, whether SPF, DKIM and DMARC protect your mail, who registered the name and until when.
- **Certificate**: who signed it, for which names, until when, and whether a browser accepts it. For a server that is not a website, write the port after the name: `mail.example.com:993`.
- **Request**: any method, headers and body, with the redirects and the times. Paste a `curl` command in the address and it fills the form; **Copy as curl** gives it back. Your `.test` sites answer over HTTPS too.
- **Ports**: which program holds a port of this computer, and whether a port of another one is open.

The last addresses you asked about are one click away until you close the window.

## Convert, generate, try

| Tool | What it does |
|---|---|
| **Encode and decode** | Base64, URL, HTML, hexadecimal, Unicode escapes. It sees when a text is encoded already, and offers to decode it |
| **JSON and PHP** | JSON made tidy, and turned into a PHP array or back |
| **cURL to Laravel** | A `curl` command as a call of the `Http` facade |
| **Dates** | Timestamps and dates in the forms of a database, of HTTP and of ISO 8601 |
| **Text** | `camelCase`, `snake_case`, slugs as Laravel makes them; lines to sort, clean and count |
| **Compare** | Two texts, line by line |
| **Keys and ids** | `APP_KEY`, secrets, passwords, UUID and ULID |
| **Hashes** | MD5, SHA and HMAC, and whether one matches the signature of a webhook |
| **Password hash** | What `Hash::make()` stores, and whether a password matches it |
| **QR code** | Of an address, a text or a Wi-Fi network |
| **Cron** | What a line means, when it runs next, and how Laravel writes it. A whole line of crontab will do |
| **Regular expressions** | Matches, groups and what is left after replacing |
| **Token (JWT)** | What it says, and whether a secret signed it |
| **Address** | The parts of a URL, and its parameters to edit |
| **Permissions** | `755` and `rwxr-xr-x`, and what is right for a site |

What you type stays while the window is open, so you can go and come back. Passwords, secrets and tokens are forgotten as soon as you leave the page. Nothing you type is written to disk: only the names of the tools you pinned and used are.
