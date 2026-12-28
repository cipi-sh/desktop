<?php

return [
    'path' => '/docs/git/',
    'title' => 'Git',
    'description' => 'See what each repository needs in Cipi Desktop: changes to commit, commits to push, conflicts to resolve. Stage by line, and stop before a secret is committed.',
    'lead' => 'All your repositories in one list, with what each one is waiting for. The projects you serve are in it already.',
    'og' => ['title' => 'What each repository {is waiting for}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('git', 'The list of repositories: which have changes, commits to push, a merge with conflicts') ?>
<p>It uses the <code>git</code> of your computer, with your settings, your credentials and your hooks. <strong>Fetch all</strong> asks every remote what is new.</p>
<h2 id="commit">Commit</h2>
<p>The changes with the diff beside them. Stage a file, a piece, or some lines. Cipi stops before you commit a <code>.env</code>, or something that looks like a key or a token.</p>
<h2 id="branches">Branches</h2>
<p>Create, switch, merge, rename and delete them; pull and push with how many commits each would move. If your changes are in the way of a switch, it offers to put them aside. A branch whose commits are nowhere else is not deleted without telling you.</p>
<h2 id="conflicts">Conflicts</h2>
<p>Both sides of each one, and you take the first, the second, or both. <strong>Abort</strong> puts everything back as it was.</p>
<h2 id="servers">And the servers</h2>
<p>If you have <a href="/docs/servers/">servers with Cipi</a>, a repository shows which application runs which branch, and the commits a deploy would bring.</p>
<?= guide('guide/git.md', 'The whole guide:') ?>
<?php },
];
