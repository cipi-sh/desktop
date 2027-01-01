# Security

The **Security** area goes through the sites of this computer, one after the other, all day, and tells you when there is something new. Each problem comes with why it matters and how to solve it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/security-dark.png">
  <img src="../screenshots/security-light.png" alt="The sites by what was found in them, with the five stages of the last look">
</picture>

## Turn it on

The watch is **off** until you turn it on, from the page of the area. Until then, **Look at all now** goes through your sites once.

Then you choose how often, from every hour to every week, and which sites. It also looks again when something changes: the packages, the settings, the plugins, or a new commit. A notification tells you of what is new, if it is critical or high. It goes on with the window closed, as long as Cipi is open.

## What it looks at

| Stage | |
|---|---|
| **Packages** | known vulnerabilities, versions of PHP and frameworks that nobody fixes any more, packages just published, WordPress plugins that were taken down |
| **Secrets** | keys and passwords written in the code, or an `.env` that Git keeps |
| **Settings** | `.env`, `wp-config.php`, and who can write to the files |
| **Code** | what the site does with what a visitor sends, and the traces of a break-in |
| **From outside** | what it answers to somebody who asks for `.env`, `.git`, a backup or a log |

**Laravel** sites are read by [Checkpoint](https://checkpoint.web.ap.it). Cipi has a copy of its own: nothing is added to your project, and the app is not started.

**WordPress** sites are compared with what WordPress.org released: a file of the core that is different, or one too many, is worth a look.

## Solve a problem

Open it. It says where it is, why it matters and what to do, and offers the shortest way there:

- the **file**, at its line, in the [editor of the site](site-page.md#the-code);
- the **command**, in the terminal of the site: you see it before it runs;
- the **assistant**, with everything it has to know;
- the **advisory**, for a vulnerability that has one.

Some are only right on your computer, such as `APP_DEBUG=true`. Those are under **Only once it is online**, and do not count as a problem here.

If one is fine as it is, **Leave it alone** takes it away, and asks why. What was solved stays under **Solved**, with its date.

A site that is also online can be looked at from outside there too: write its address on the page of the site.

## What leaves your computer

The code does not. The names and versions of the packages are asked of [osv.dev](https://osv.dev), [Packagist](https://packagist.org), [php.net](https://www.php.net) and [endoflife.date](https://endoflife.date), and those of plugins and themes of WordPress.org. Packages from a private place are not named to osv.dev.

## What it is not

It finds what is known and what is written badly in one place. It does not replace somebody who tries to get in, and a site without problems here can still have one. For a page that is online, [Site check](toolbox.md#check-a-site) looks at its headers, cookies and certificate.
