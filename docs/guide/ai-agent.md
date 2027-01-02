# AI Agent

The **AI Agent** area is one assistant for all your projects. Ask it something that no single site can answer, or to do the same thing in three of them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/agent-dark.png">
  <img src="../screenshots/agent-light.png" alt="The agent after it looked at every project: what is left to do in each, with links to open it">
</picture>

It is the [assistant of a site](site-page.md#the-assistant), with the same accounts: **Claude Code**, **Codex** or **Cursor**, with the subscription you have, an API key or a [model on your computer](local-models.md). Here it knows every project: where it is, its framework and PHP version, its address, and whether it has a [brief](brief.md), [tasks](tasks.md) and [docs](docs.md).

Some things to ask:

- what is left to do, project by project;
- what is not committed or not pushed yet;
- which packages are old or vulnerable;
- take the login of one project and use it in another.

Write `@` and the name of a project, or of a file in it.

## What it may do

- **All the projects**, below the box, limits it to some of them. The others are left out of what it is told, and of what it may change.
- **Runs Cipi** lets it use Cipi itself: sites, PHP, databases, services, logs and the mail that was caught. It is off until you turn it on, and it asks before it changes something.
- **MCP servers** are [those of every project](mcp-servers.md): **Settings › MCP servers**.
- **Plan**, **Ask first**, **Edit** and **Autopilot** are [the same as in a site](site-page.md#the-assistant).

Every change says which project it is in, shows its diff, and can be undone message by message.

> What you write, and the files the agent reads, go to the company that makes it, with your account. With a [model on your computer](local-models.md) they go nowhere.

To let an assistant *outside* Cipi use it, see [AI agents](ai-agents.md).
