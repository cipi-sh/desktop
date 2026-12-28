# desktop.web.ap.it: the site

The site Netlify publishes from `site/` is **built**, not written by hand: change the sources here, run the build, and commit both. It tells the local environment, on its own; the whole of the app is in [`docs/`](../../docs/README.md), and the servers on [cipi.sh](https://cipi.sh/docs).

| Source | What it is |
| --- | --- |
| `pages/*.php` | One file per page: its address, title, description, lead, social card, and body (HTML with the helpers below) |
| `partials/layout.php` | The shell of every page: head and SEO, header, sidebar, table of contents, footer, search |
| `helpers.php` | `shot()`, `clips()`, `term()`, `code()`, `tree()`, `callout()`, `table()`, `cards()`, `guide()`, `install()`, `icon()`, `logo()`, and the order of the docs (`nav_sections()`) |
| `family.php` | The carousel of the sibling projects, the same on each of their sites |
| `clips.php` | The clips: short scenes over the pictures, with a camera, a cursor and a caption |
| `shots.mjs` | The pictures of the app, for [`scripts/screenshots`](../../scripts/screenshots/README.md) |
| `assets/` | `site.css`, `site.js` (search, theme, clips, terminal), and the fonts of Cipi: Schibsted Grotesk and JetBrains Mono (OFL) |
| `media.mjs` | The pictures as WebP in `site/img/shots/`, and the icons from `site/favicon.svg` |
| `og.mjs` | One social card per page in `site/og/` |

The colours are those of [cipi.sh/brand](https://cipi.sh/brand). The mark is the one of Cipi with a screen in the lime square: `site/brand/`, and `apps/desktop/src-tauri/icons/icon.svg` for the app.

## Build

```bash
php tools/docs-site/build.php
```

It needs only PHP 8.1. It writes the pages, the search index, `sitemap.xml`, `robots.txt`, `llms.txt` and `llms-full.txt`, and fails when a link, an anchor or a guide of this repository is not there. The version comes from `apps/desktop/package.json`: `scripts/release.sh` builds the site with each release.

The pictures need Node, `npm ci` in `apps/desktop` and, once, `npm install` in this directory:

```bash
NODE_PATH="$(npm root --global)" node scripts/screenshots/shoot.mjs --shots=tools/docs-site/shots.mjs --out=tools/docs-site/.shots
```

```bash
node tools/docs-site/media.mjs
```

```bash
node tools/docs-site/og.mjs
```

The first takes them all, or only the names you give; the second is for when a picture or the icon changed, the third for when a title did. Then build again. Look at it with `php -S 127.0.0.1:8090 -t site`, in light and dark, on a laptop and on a phone.

## Writing a page

```php
<?php

return [
    'path' => '/docs/my-page/',               // the address; add it to nav_sections() in helpers.php
    'title' => 'My page',                     // the <title> and the search
    'nav' => 'My page',                       // the sidebar, if it is not the title
    'description' => 'One sentence for search engines and the social card.',
    'lead' => 'The paragraph under the title.',
    'og' => ['title' => 'My {page}', 'kicker' => 'Docs · Sites'],   // {…} is highlighted
    'body' => function () { ?>
<h2 id="a-section">A section</h2>
<p>Text, with <code>code</code>.</p>
<?= code('cipi-local status') ?>
<?= shot('sites', 'What the picture shows, for a screen reader') ?>
<?= guide('guide/sites.md', 'The whole guide:') ?>
<?php },
];
```

- A page says what somebody needs to begin; the guide it links has the rest. When a command changes, change both.
- Every `<h2>` and `<h3>` gets an entry in the table of contents and in the search.
- A shot of a clip has `cam` `[scale, focus x, focus y]` and `cur` `[x, y]`, fractions of the picture: when a page of the app changes and its picture is taken again, check the clips that use it.
