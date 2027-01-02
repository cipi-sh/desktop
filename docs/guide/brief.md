# Brief

The **Brief** area holds what a project should become: a page of questions, your thoughts, drawings, and the files you were given. You read it, and so do Claude Code, Codex and Cursor, which turn it into [tasks](tasks.md) and then into code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/brief-dark.png">
  <img src="../screenshots/brief-light.png" alt="The brief of a project: the questions, the thoughts, the drawings and the documents">
</picture>

## Start one

Choose a site from the list. For something that is not a project yet, **New brief**: it is kept in `~/Briefs`, and **Move it into a site** takes it there when the site exists.

Two things are asked at the start, and can be changed later from the **⋯**:

- **Tell every assistant about it** adds three lines to `AGENTS.md` and `CLAUDE.md`, so an assistant that runs outside Cipi finds it too;
- **Keep it out of Git** leaves it on this computer only. Otherwise it is committed with the code, and who works on it reads the same.

## Write in it

| | |
|---|---|
| **The brief** | A few questions: what it is, for whom, what has to work first, what it is not. Write as much as you know |
| **Thoughts** | One line and <kbd>Enter</kbd>. Open one to write more, or to **Make a task of it** |
| **Drawings** | Boxes, screens, people, data and arrows. Double-click for a box, then pull one of its dots to go on |
| **Documents** | Offers, texts, exports, pictures. Drop them anywhere on the page |

Everything saves by itself. If an assistant changes what you have open, the page follows; if both of you changed it, you see it and choose.

**Ask me the questions** has the assistant interview you, a few questions at a time, and write down what you answer. **Draw how it works** makes the first drawing from your words.

## From the brief to the work

**Make the tasks** reads all of it, looks at the code that is there, and writes the tasks in order. They are on the [board](tasks.md). Later, **Add what is missing** does the same with what you wrote since.

## With Larapilot or Partitura

If a project uses [Larapilot](https://larapilot.web.ap.it) or [Partitura](https://partitura.web.ap.it), that one leads the work. The brief is where it starts from: **Start the inception** hands it over, and its product requirements and stories are made with its own commands. Cipi shows them, and never writes in `.larapilot` or `.partitura`.

Without them, the brief and its tasks are a shorter way to the same place.

## The files

It is all plain text in `.brief`, in the folder of the project:

| | |
|---|---|
| `BRIEF.md` | the page of questions |
| `notes/` | the thoughts, with their day |
| `drawings/` | each one as [Mermaid](https://mermaid.js.org), which GitHub draws too, and as a picture |
| `documents/` | the files you added |
| `tasks/` | the [tasks](tasks.md) |
| `README.md` | how an assistant uses all this |

`.brief` and not `.idea`, which is where PhpStorm keeps its own settings.
