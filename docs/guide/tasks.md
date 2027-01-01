# Tasks

The **Tasks** area is the work of each project, on a board with four columns. You do it, or you give it to an assistant.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/tasks-dark.png">
  <img src="../screenshots/tasks-light.png" alt="The board of a project: an assistant does a task, and another waits to be checked">
</picture>

| Column | |
|---|---|
| **Backlog** | What comes next, the first on top |
| **In progress** | Being done now |
| **To check** | Done by the assistant: have a look |
| **Done** | Checked by you |

## Add tasks

Write a line under **Backlog** and press <kbd>Enter</kbd>, or let the assistant make them from the [brief](brief.md). Open one to say what and why, and under **Done when** what has to be true at the end. An assistant works better with two to five lines there, and ticks them as it sees them work.

Drag a task to change its order or its column.

## Have them done

- **Give it to the assistant**, in a task, starts that one.
- **Work through the backlog** does one after the other, from the top. One at a time in a project, because two would change the same files.

What the assistant says is in the panel on the right, where it asks when it needs you. When it is finished the task moves to **To check**, with what was done and how it was tried. Only you move it to **Done**. If something is not right, **Send it back** with the reason: who takes it up again reads that first.

It stops at a task that it could not finish, because the next one may need it.

## With Larapilot or Partitura

Their stories are on the same board, with a dashed border, and move when their own commands move them. Open one for its next step. What you add can be a **Small job**, which stays here, or a **Story**, which [Larapilot](https://larapilot.web.ap.it) or [Partitura](https://partitura.web.ap.it) makes.

## The files

Each task is a file in `.brief/tasks`, such as `012-remind-by-email.md`. Change it where you like, also from a terminal: the board follows.

```markdown
---
status: backlog
order: 30
---

# Remind members by email the evening before

One mail at 18:00 to who has booked for tomorrow.

## Done when

- [ ] Who cancels before 18:00 gets none
- [ ] A test covers it
```
