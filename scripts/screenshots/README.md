# The interface on made-up data

`mock.js` and the files in `mocks/` play the app behind the interface, so it runs
in a plain browser: no daemon, no Tauri build, and nothing on your computer is
touched. It is the quickest way to work on a page.

```bash
cd apps/desktop && npm run demo
```

The address takes options before the `#`: `?theme=dark`, `?daemon=down` for a
service that does not answer, `?onboarding=true` for the first run. A command that
nothing answers yet is logged in the console as `unmocked`; add it to the file of
its area.

`npm run tour:build` makes the same thing into `site/tour/app`, for the product tour of
[desktop.cipi.sh](../../tools/docs-site/README.md). `tour.js` is what only that one
needs.

## Pictures

```bash
NODE_PATH="$(npm root --global)" node scripts/screenshots/shoot.mjs
```

It takes every picture in `shots.mjs`, light and dark, into `docs/screenshots`.
Name some to take only those. `--shots=<file>` takes the ones of another list and
`--out=<folder>` puts them elsewhere: [desktop.cipi.sh](../../tools/docs-site/README.md)
has its own. It needs [Playwright](https://playwright.dev) with
its Chromium. The committed ones are reduced to 256 colours, which keeps them small.
