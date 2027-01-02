# Passwords in the browsers

An extension fills in the passwords of [the vault](vault.md) in the pages you open, and offers to keep the ones you type. It works beside any other password manager, and one switch turns it off.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/passwords-browsers-dark.png">
  <img src="../screenshots/passwords-browsers-light.png" alt="The page that adds the extension to a browser">
</picture>

## Add it

In **Passwords**, open **In the browsers** and turn it on. The same page is in **Settings**. It lists the browsers on your computer, with the steps for each:

- **Chrome, Chromium, Edge, Brave, Arc, Opera, Vivaldi**: turn on *Developer mode* in the page of the extensions, and drag the folder **Cipi Passwords** onto it. It stays there, and new versions of Cipi update it.
- **Firefox, LibreWolf, Zen**: load it as a temporary add-on. Firefox forgets it when it closes, because it keeps only what Mozilla has signed, and this is not signed yet. You add it again in the same way. It needs Firefox 140 or later.

Then press the icon of Cipi in the toolbar and **Connect**. Cipi shows a number: choose **Allow** if the browser shows the same one. You do it once for each browser, and can **Disconnect** it from the same page.

## Use it

In a field for a username, a password or a code there is a small mark. Press it to see what Cipi has for that site, and choose. Nothing is filled in by itself.

| | |
|---|---|
| **⌥⇧L**, Alt+Shift+L | fill in the password of this page |
| **⌘⇧U**, Ctrl+Shift+U | open the window of the extension |
| **⌥⇧O**, Alt+Shift+O | turn it on or off |

When you sign in with a password that Cipi does not have, or that changed, it offers to keep it. **Never here** stops asking for that site. In a form for a new password, the first choice makes one.

The window under the icon has the passwords of the page, and searches all of them. **Use it here too** adds the address of the page to a password that was saved for another.

## Turn it off

The first thing in the window is the switch. When it is off:

- no script of the extension is in any page, the open ones included;
- there is no mark in the fields, and nothing is offered;
- Cipi is asked nothing, and the program that talks to it is not running;
- the icon is grey.

It is as if it were not installed, until you turn it on again. You can also turn it off for one site only, take away just the mark in the fields, or stop the offers to keep a password.

## What is safe about it

- The browser talks to Cipi inside your computer. There is no account, no server and no open port.
- A list in the browser has names and usernames only. A password leaves the vault one at a time, when you choose it, and only for a page of the site it was saved for. One saved for `https` is never given to a page without it, except on your own computer.
- The master password is never asked in the browser. When the vault is locked, the extension says so and brings Cipi in front.
- A page cannot press the menu for you. In Chrome and the others made from it, a menu that the page has covered does not work either, and comes back in front.

## When it does not work

- **Cipi is not open.** The passwords are in Cipi, so it has to be running. The extension can open it.
- **Cipi does not answer.** Check that **In the browsers** is on. On Linux, a browser installed as a Snap or a Flatpak is closed in a box that does not let it reach other programs: use the one of your distribution.
- **Safari** takes only extensions that come inside an app made with Apple's tools, so it is not covered. Use the copy buttons of the vault.
