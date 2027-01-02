<?php

return [
    'path' => '/docs/brief/',
    'title' => 'The brief of a project',
    'nav' => 'Brief',
    'description' => 'Write what a project has to do in Cipi Desktop: questions, thoughts, drawings and documents, as plain text in the repository, read by you and by your AI assistant.',
    'lead' => 'What it is, who it is for, what has to work first, what stays out. Before the code there is this, and it is worth writing down where the code will be.',
    'og' => ['title' => 'Write it down, {before the code}', 'kicker' => 'Docs · Plan it'],
    'body' => function () { ?>
<?= film('plan') ?>
<h2 id="write">Write in it</h2>
<?= table(['', ''], [
    ['<strong>The brief</strong>', 'A few questions. Write as much as you know'],
    ['<strong>Thoughts</strong>', 'One line and <kbd>Enter</kbd>. Later one can become a task'],
    ['<strong>Drawings</strong>', 'Boxes, screens, people, data and arrows'],
    ['<strong>Documents</strong>', 'Offers, texts, exports, pictures: drop them on the page'],
]) ?>
<?= shot('drawing', 'A drawing of how a booking works: people, screens, a choice, the data') ?>
<p><strong>Ask me the questions</strong> has the assistant interview you, and write down what you answer. <strong>Draw how it works</strong> makes the first drawing from your words.</p>

<h2 id="tasks">From the brief to the work</h2>
<p><strong>Make the tasks</strong> reads all of it, looks at the code that is there, and writes the tasks in order on the <a href="/docs/tasks/">board</a>. What you write later is added with <strong>Add what is missing</strong>.</p>

<h2 id="files">Plain text, in the project</h2>
<?= tree('<b>.brief/</b>
├── BRIEF.md        <i>the page of questions</i>
├── notes/          <i>the thoughts</i>
├── drawings/       <i>as Mermaid, and as a picture</i>
├── documents/      <i>the files you added</i>
└── tasks/          <i>the board, a file for each task</i>', 'In the project') ?>
<p>It is committed with the code, or kept out of Git if you prefer. For something that is not a project yet, a brief lives in <code>~/Briefs</code> and moves into the site when there is one.</p>

<h2 id="larapilot">With Larapilot or Partitura</h2>
<p>Where a project uses <a href="https://larapilot.web.ap.it">Larapilot</a> or <a href="https://partitura.web.ap.it">Partitura</a>, that one leads the work, and the brief is where it starts from. Cipi shows what they make, and never writes in their folders.</p>
<?= guide('guide/brief.md', 'The whole guide:') ?>
<?php },
];
