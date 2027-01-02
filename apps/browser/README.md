# Cipi Passwords

The extension that fills in and keeps the passwords of Cipi in Chrome, Chromium,
Edge, Brave, Arc, Opera, Vivaldi, Firefox, LibreWolf and Zen. For who uses it:
[Passwords in the browsers](../../docs/guide/passwords-in-browsers.md).

It is plain JavaScript, with nothing to build. Cipi has these files inside
(`apps/desktop/src-tauri/src/areas/vault/browser.rs`) and writes them in a folder
of yours, which is the one a browser loads.

| File | What it does |
| --- | --- |
| `background.js` | Turns the extension on and off, and talks to Cipi. |
| `content.js` | The mark in the fields, its menu, and the offer to keep a password. |
| `popup.*` | The window of the icon. |

## How it reaches Cipi

The browser starts a program that Cipi has told it about
([native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)):
it is the app itself, which then only passes messages on to the Cipi that is
open, over a socket that only your user can open. `crates/cipi-browser` has both
sides and decides what may be told. Nothing goes over the network.

## Trying a change

Load this folder in the browser as an unpacked extension. It has the same id as
the one that Cipi installs, so it reaches Cipi in the same way.

## For the stores

```bash
node apps/browser/pack.mjs
```

It makes one file for the Chrome Web Store (and Edge, Opera) and one for
addons.mozilla.org, in `apps/browser/dist`. The Chrome Web Store gives the
extension an id of its own: add it to `CHROME_IDS` in
`crates/cipi-browser/src/browsers.rs`, or Cipi does not let it in. Firefox keeps
the id of the manifest.
