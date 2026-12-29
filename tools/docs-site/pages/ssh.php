<?php

return [
    'path' => '/docs/ssh/',
    'title' => 'SSH and files',
    'nav' => 'SSH',
    'description' => 'A terminal on your servers and their files over SFTP, inside Cipi Desktop: connections and keys in the vault, jump hosts, split panes, fingerprints checked.',
    'lead' => 'A terminal on any server you can reach, and its files beside it. The keys come from the vault, or from the agent you already use.',
    'og' => ['title' => 'A terminal, {and its files}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('terminal', 'A terminal open on a production server, with the list of the servers by project') ?>
<h2 id="add">Add a server</h2>
<p><strong>Vault</strong> › <strong>SSH</strong> › <strong>New connection</strong>. Paste the command you use now, <code>ssh -p 2222 deploy@web.example.com</code>, and the form fills itself. The servers of your <code>~/.ssh/config</code> come in all together from <strong>Import</strong>.</p>
<p>To go somewhere once, type its address in the search box and press <kbd>Enter</kbd>.</p>

<h2 id="sign-in">How it signs in</h2>
<ul>
  <li>With your SSH agent and the keys in <code>~/.ssh</code>, as you do now;</li>
  <li>with a key kept in the vault, which is never written on the disk;</li>
  <li>with a password, saved or asked each time;</li>
  <li>through another server first, if that is the only way in.</li>
</ul>
<p>The first time, Cipi shows the fingerprint of the server before it sends anything. If a server you know shows up with another one, it stops and says so.</p>

<h2 id="terminal">The terminal</h2>
<p>Each server is a tab that stays connected while you work elsewhere. Split it in up to four, keep the commands you repeat as <strong>snippets</strong>, reconnect with a click. On a server you marked <strong>Production</strong>, pasting several lines asks first.</p>

<h2 id="files">The files</h2>
<p>Drop files to upload them. Open a text file, change it, save: it is written back, and if somebody changed it in the meantime you decide which one stays.</p>

<h2 id="keys">Keys</h2>
<p><strong>Keys</strong> makes them, Ed25519 or others, and puts the public half on a server for you, so that it stops asking for a password.</p>
<?= guide('guide/ssh.md', 'The whole guide:') ?>
<?php },
];
