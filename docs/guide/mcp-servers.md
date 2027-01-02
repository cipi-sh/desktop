# MCP servers

An [MCP](https://modelcontextprotocol.io) server gives an assistant something to work with besides your files: the errors in Sentry, the board in Linear, a browser, the docs of a library, the stock of your warehouse. You add it to Cipi once, and **Claude Code**, **Codex** and **Cursor** all have it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/mcp-dark.png">
  <img src="../screenshots/mcp-light.png" alt="The MCP servers of a site: one on this computer, one in the file of the project, and those of every project">
</picture>

There are two places for them:

| | |
|---|---|
| **Settings › MCP servers** | for every project, and for the [AI Agent](ai-agent.md) |
| **Settings** in the [page of a site](site-page.md) | only for that project. Here you also turn off the ones it does not need |

## Add one

**Add a server** takes it from wherever you have it:

- **paste it**: an address, a command, or the JSON that the instructions of a server give for any other program;
- **choose a file**: a script of yours, a program, an `.mcpb` bundle, or a file of settings;
- **choose a folder**: a server you are writing. Cipi finds out how to start it, in Node, Python or PHP;
- **from your other programs**: Claude Code, Claude Desktop, Codex, Cursor and VS Code;
- **from the project**: Laravel Boost, or the servers in `routes/ai.php` of Laravel MCP;
- **well known**: Sentry, Linear, GitHub, Notion, Playwright and others, ready to add.

Cipi then starts it and shows its tools. If it wants you to sign in, your browser opens on its page, and one sign-in is enough for all three assistants. If it does not start, you read what it said.

An address can be on your computer too, such as `https://shop.test/mcp/orders`.

## Who has it

When you add a server to a site you choose:

| | |
|---|---|
| **Only this site** | kept on this computer |
| **Every project** | the same as adding it in Settings |
| **The whole team** | written in `.mcp.json` in the project, for you to commit. Its secrets stay with you: the file has `${NAME}` in their place |

You can move it later, from the `···` of its row. When two have the same name, the one of the project wins.

## Servers that come with a project

A project you cloned can have a `.mcp.json` or a `.cursor/mcp.json`. What is in them is a command that somebody else wrote and that would run on your computer, so **nothing in them starts before you look at it and say yes**. If it changes, Cipi asks again, and what you gave to the old one, such as a token or a sign-in, is not given to the new one. This also holds for a `.mcp.json` in the folders above the project.

## Who uses it, and when it asks

A server can do anything its tools do, so **Use it without asking me** is off when you add it. Not every assistant can stop to ask:

| | Asking first | Without asking |
|---|---|---|
| **Claude Code** | asks before each use | uses it on its own |
| **Codex** | only the tools that say they just read | uses it on its own |
| **Cursor** | goes without it | uses it on its own |

In **Plan** and **Ask first**, where nothing changes without you, Codex keeps to the tools that read and Cursor goes without. The conversation says so when an assistant goes without a server.

Whether a tool only reads is what the server says of itself. Add only servers you trust.

## What is kept, and where

- Secrets and sign-ins are in the keychain of this computer. An assistant gets them when it starts working: they are never in its command line or in a file of the project. Claude Code and Cursor read them from a file that only you can open, and that is deleted when they finish.
- The list is in the settings of Cipi, on this computer.
- What you have set up in the programs themselves, in `~/.claude.json` or in `~/.codex/config.toml`, still works as before. When a name is the same, the server you gave to Cipi is used.

## See also

- [The page of a site](site-page.md#the-assistant): the assistant beside the code.
- [AI agents](ai-agents.md): the other way round, to let an assistant outside Cipi use Cipi.
