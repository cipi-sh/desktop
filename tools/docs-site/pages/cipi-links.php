<?php

return [
    'path' => '/docs/cipi-links/',
    'title' => 'A server in one link',
    'nav' => 'Cipi links',
    'description' => 'Cipi links: a server, or one of its apps, in an encrypted link. Cipi Desktop opens it with its code and keeps the SSH connection, the databases and the passwords in its vault.',
    'lead' => 'The address, the user, the key, the three databases and their passwords: a server with Cipi puts them all in one encrypted link. Click it, enter its code, and work.',
    'og' => ['title' => 'A whole server {in one link}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('cipi-link', 'What is in the link of a server, with its host and its users, before it is saved') ?>
<h2 id="make">Make one</h2>
<p>On a server with <a href="https://cipi.sh/">Cipi</a> 6.4 or newer, for the whole server or for one app:</p>
<?= code("sudo cipi link server\nsudo cipi link app shop", 'bash', 'On the server') ?>
<p>It prints a link, and the code that opens it. Send them to a colleague in two different ways.</p>
<?= callout('<p><strong>A link does not expire.</strong> Who has both has the passwords, until they are changed on the server.</p>', 'warn') ?>

<h2 id="open">Open it</h2>
<p>Click the link, or <strong>Paste a Cipi link</strong> in Servers, SSH, Databases or Passwords, and enter the code. You see what is in it, with every host and user, before anything is saved:</p>
<ul>
  <li><strong>What is new</strong> goes in the <a href="/docs/vault/">vault</a>, in a folder with the name of the server. The databases already know which <a href="/docs/ssh/">SSH connection</a> to go through.</li>
  <li><strong>What you have</strong> only gets its new password. Names, folders and notes stay as you left them.</li>
  <li><strong>Where the server takes a key</strong>, you choose yours: a private key is never in a link.</li>
</ul>
<p>A link made with <code>--api</code> also has a token to add the server to <a href="/docs/servers/">Servers</a>. Cipi asks you about it, apart.</p>

<h2 id="safe">Is it safe to click one?</h2>
<p>Any page can have a link to click, so a click only opens the window, with the link filled in. Nothing is read, saved or connected before you enter the code and confirm. If you did not expect it, close the window.</p>
<p>The link is opened on your computer, with AES-256-GCM and a code of 125 random bits. Nobody is asked anything.</p>
<?= guide('guide/cipi-links.md', 'The whole guide:') ?>
<?php },
];
