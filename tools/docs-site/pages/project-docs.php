<?php

return [
    'path' => '/docs/project-docs/',
    'title' => 'The docs of a project',
    'nav' => 'Docs of a project',
    'description' => 'Write how a project works in Cipi Desktop: pages in a tree, committed with the code in .docs, with drawings, and a warning when the code they describe has changed.',
    'lead' => 'How to set it up, how its parts fit, why it was done that way. Pages in a tree, as in a wiki, except that they are in the repository and know when they are old.',
    'og' => ['title' => 'Docs that know {when they are old}', 'kicker' => 'Docs · Plan it'],
    'body' => function () { ?>
<?= film('docs') ?>
<h2 id="start">Start</h2>
<p>Choose a site, then an empty page, or let the assistant read the project and write the ones worth having. You correct them.</p>

<h2 id="write">Write a page</h2>
<p><strong>Edit</strong> turns the page into an editor, in the same place. It is Markdown that looks like the page while you write, and saves by itself.</p>
<?= table(['Type', ''], [
    ['<code>/</code>', 'A heading, a table, code, a note, a picture, a drawing'],
    ['<code>@</code>', 'A link to another page, or to a file of the code'],
    ['Paste or drop', 'A picture goes in the page and in <code>.docs/files</code>'],
]) ?>
<p>Drag a page to move it. Its links, and those that lead to it, are corrected.</p>

<h2 id="old">Pages that are not old</h2>
<p>Name a file of the code in a page, <code>app/Actions/BookClass.php</code> for example. When it changes after the page was written, the page says so. <strong>Bring it up to date</strong> has the assistant correct it, <strong>It is still right</strong> takes the note away.</p>

<h2 id="share">Share them</h2>
<p><strong>Commit</strong> takes the pages you choose and nothing else of your work. GitHub and GitLab show them too, with their drawings. Who joins the project reads them, and so does the <a href="/docs/assistant/">assistant</a> before it changes something.</p>
<?= callout('<p>A site that is served whole, without a <code>public</code> folder, would put <code>.docs</code> online with the rest. Keep it out of the upload. Cipi reminds you when you start.</p>', 'warn') ?>
<?= guide('guide/docs.md', 'The whole guide:') ?>
<?php },
];
