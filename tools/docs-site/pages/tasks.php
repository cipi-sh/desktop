<?php

return [
    'path' => '/docs/tasks/',
    'title' => 'The board of a project',
    'nav' => 'Tasks',
    'description' => 'A board for each project in Cipi Desktop: write tasks or let the assistant make them from the brief, have them done one at a time, and check each one before it is done.',
    'lead' => 'Four columns for each project. You do the tasks, or you give them to the assistant, and nothing is done until you have looked at it.',
    'og' => ['title' => 'The backlog, {worked through}', 'kicker' => 'Docs · Plan it'],
    'body' => function () { ?>
<?= shot('tasks', 'The board of a project: the assistant does a task, and another waits to be checked') ?>
<h2 id="add">Add tasks</h2>
<p>Write a line under <strong>Backlog</strong> and press <kbd>Enter</kbd>, or let the assistant make them from the <a href="/docs/brief/">brief</a>. Open one to say what and why, and under <strong>Done when</strong> what has to be true at the end: two to five lines there, and an assistant works better.</p>
<?= shot('task', 'A task opened: what it is about, when it is done, and what the assistant says it did') ?>

<h2 id="do">Have them done</h2>
<ul>
  <li><strong>Give it to the assistant</strong>, in a task, starts that one.</li>
  <li><strong>Work through the backlog</strong> does one after the other, from the top.</li>
</ul>
<p>One at a time in a project, because two would change the same files. When it is finished the task is under <strong>To check</strong>, with what was done and how it was tried. Only you move it to <strong>Done</strong>; or you <strong>send it back</strong> with the reason, and whoever takes it up again reads that first.</p>

<h2 id="file">A task is a file</h2>
<?= code(<<<'TXT'
---
status: backlog
order: 30
---

# Remind members by email the evening before

One mail at 18:00 to who has booked for tomorrow.

## Done when

- [ ] Who cancels before 18:00 gets none
- [ ] A test covers it
TXT, 'text', '.brief/tasks/012-remind-by-email.md') ?>
<p>Change it where you like: the board follows. The stories of <a href="https://larapilot.web.ap.it">Larapilot</a> and <a href="https://partitura.web.ap.it">Partitura</a> are on the same board, and move with their own commands.</p>
<?= guide('guide/tasks.md', 'The whole guide:') ?>
<?php },
];
