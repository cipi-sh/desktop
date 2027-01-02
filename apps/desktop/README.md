# The desktop app

The window: Vue 3, TypeScript and Tailwind in `src/`, on Tauri v2 in
`src-tauri/`. How to build, test and package it is in
[CONTRIBUTING.md](../../CONTRIBUTING.md). This page is about where things are.

## Two kinds of areas

**Local** is a client of the background service, exactly like the command line.
`src/ipc/client.ts` calls a Tauri command, the command sends one request to
`cipid`, and all behaviour is in the service and its crates.

The other areas have nothing to do with the service. Each is a
folder in `src/areas/` with its pages, its sidebar and its entries for the
palette, and a file in `src-tauri/src/areas/` that maps commands to a crate:

| Area | Crates |
| --- | --- |
| Servers | `cipi-remote`, `cipi-connectors` |
| SSH, Databases, Passwords | `cipi-vault`, `cipi-secrets`, `cipi-ssh`, `cipi-dbclient` |
| Git | `cipi-git`, `cipi-connectors` |
| Images | `cipi-image` |
| Security | `cipi-guard` |
| Toolbox | `cipi-checks` |
| MCP servers, in the settings | `cipi-mcp-client` |

**AI Agent**, **Brief**, **Tasks**, **Docs** and **API** have no crate: what they keep is
in the files of a project, and the assistants are the programs of their makers
(`assistants.rs`).

An area is an `AreaModule` (`src/areas/types.ts`), listed in `src/areas/index.ts`.
The rail, the routes, the palette and the shortcuts all follow from that list.

## Around them

| Path | What is there |
| --- | --- |
| `src/components/ui/` | Buttons, dialogs, lists and the rest, in Cipi's style |
| `src/components/shell/` | The rail and the sidebar |
| `src/style.css`, `tailwind.config.js` | The brand: colours, type, the two themes |
| `src/lib/shortcuts/` | The palette and the keyboard |
| `src/i18n/` | The words of the Local area. The other areas have theirs in the page |
| `scripts/` | The macOS disk image, and an icon for development on Linux |

## Try it

```bash
npm run demo        # the interface in a browser, on made-up data
npm run tauri dev   # the app, with a cipid already running
```

On Linux, run `scripts/install-dev-desktop.sh` once to give the development
window its icon.
