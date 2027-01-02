# Docs

The **Docs** area is where you write how a project works: how to set it up, how its parts fit, why something was done that way. They are pages in a tree, as in a wiki, and they are committed with the code.

Who joins the project reads them. So do Claude Code, Codex and Cursor, before they change something.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/docs-dark.png">
  <img src="../screenshots/docs-light.png" alt="A page of the docs, with a drawing, and a note that the code it talks about changed">
</picture>

## Start

Open a site from the list, and choose:

- **Let the assistant write them**: it reads the project and writes the pages that are worth having. Then you correct them;
- **Start from an empty page**.

## Write a page

**Edit** turns the page into an editor, in the same place. It is Markdown that looks like the page while you write, and it saves by itself.

| | |
|---|---|
| `/` | a heading, a list, a table, code, a note, a picture, a **drawing** |
| `@` | a link to another page, or to a file of the code |
| Paste or drop | a picture goes into `.docs/files` and into the page |

A new page can start from a template: how a part works, how to do something, a decision, setting it up, when it breaks.

Drag a page to move it, or to put it under another. Its links, and those to it, are corrected.

## Pages that are not old

Name files of the code in a page, such as `app/Actions/BookClass.php`. When they change after the page was written, a note at the top says so, and the page gets a dot in the list. Then:

- **Bring it up to date** has the assistant read what changed and correct the page;
- **It is still right** takes the note away, and remembers the day.

The assistants are also told to change a page in the same commit as the code it describes.

On the right are the pages that link to this one, and the links that lead nowhere.

## Share them

**Commit** takes the pages you choose, and only those: the rest of your work stays as it is. They reach the others with your next push.

**History** shows how a page was, what changed since, and brings a version back.

GitHub and GitLab show the pages too, with their drawings.

## Search

The box of the area looks in the docs of every project. The one beside a page looks in that project, and so does <kbd>⌘K</kbd> (`Ctrl+K`) for titles.

## With Larapilot or Partitura

[Larapilot](https://larapilot.web.ap.it) and [Partitura](https://partitura.web.ap.it) write documents of their own. They are shown beside yours, **only to read**: Cipi never writes in `.larapilot` or `.partitura`, and never copies from there. It tells them where your docs are, so they read those before they plan.

What to build is theirs, or in the [brief](brief.md). How it works is here. The same goes for a `README.md` and a `docs/` folder that a project has already: they stay where they are, and are shown beside these.

## The files

| | |
|---|---|
| `.docs/README.md` | the first page |
| `.docs/how-it-works.md` | a page |
| `.docs/how-it-works/mail.md` | a page under it |
| `.docs/files/` | pictures and other files |
| `.docs/AGENTS.md` | how an assistant reads and writes these pages |
| `.docs/.order` | the order of the pages, when you changed it |

> A site that is served whole, without a `public` folder, would put `.docs` online with the rest. Keep it out of the upload, or out of reach on the server. Cipi reminds you when you start.
