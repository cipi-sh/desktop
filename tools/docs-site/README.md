# desktop.cipi.sh: the site

The site Netlify publishes from `site/` is **built**, not written by hand: change the sources here, run the build, and commit both. It tells what somebody needs to begin; the whole of the app is in [`docs/`](../../docs/README.md), and the servers on [cipi.sh](https://cipi.sh/docs).

| Source | What it is |
| --- | --- |
| `pages/*.php` | One file per page: its address, title, description, lead, social card, and body (HTML with the helpers below) |
| `partials/layout.php` | The shell of every page: head and SEO, header, sidebar, table of contents, footer, search |
| `helpers.php` | `shot()`, `player()`, `watch()`, `film()`, `term()`, `code()`, `tree()`, `callout()`, `table()`, `cards()`, `guide()`, `install()`, `icon()`, `logo()`, and the order of the docs (`nav_sections()`) |
| `family.php` | The carousel of the sibling projects, the same on each of their sites |
| `tours.php` | The chapters of the product tour: what the pointer does on the app, step by step, and what is said meanwhile |
| `assets/tour.js` | What plays them, on `site/tour/app/`: the camera, the pointer, the controls, and the mouse for who reads |
| `tours.mjs` | Plays every chapter and says which step does not find what it has to click |
| `shots.mjs` | The pictures of the app, for [`scripts/screenshots`](../../scripts/screenshots/README.md) |
| `assets/` | `site.css`, `site.js` (search, theme, tabs, terminal), and the fonts of Cipi: Schibsted Grotesk and JetBrains Mono (OFL) |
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

## The product tour

Its chapters, the films of `tours.php`, are not videos: each one is the interface of the app, built for the browser with the made-up data of [`scripts/screenshots`](../../scripts/screenshots/README.md), and a pointer that uses it. Who watches can stop it and explore at any moment. So a chapter is a few lines of `tours.php`, and it follows the app when the app changes.

Build the app in the browser again when the interface or its made-up data changed:

```bash
cd apps/desktop && npm run tour:build
```

Then look for the chapters that no longer find what they click, all of them or the ones you name:

```bash
node tools/docs-site/tours.mjs
```

`--phone` plays them on a phone, and `--pictures=<folder>` leaves a picture of each step. A step has what is said (`say`), where (`on`), what is done there (`do`), and where the camera looks when it is not there (`look`, `zoom`). `on` is an `#id`, `=the text` of a button, `~a part of it`, `@a CSS selector`, or `#id>text` for a text inside something.

`player([...])` puts the films in a page, `film('setup')` a picture that plays one, and `watch('setup')` a button. `data-tour="use" data-route="/git"` on a button opens the app on a page of it.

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
- The social card of a page shows the first picture on it.
