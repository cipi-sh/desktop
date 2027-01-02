<?php

return [
    'path' => '/docs/passwords/',
    'title' => 'Passwords in your browser',
    'nav' => 'In the browsers',
    'description' => 'The extension of Cipi Desktop for Chrome, Edge, Brave, Arc, Opera, Vivaldi, Firefox and others: fill in and keep passwords from the vault on your computer, without a cloud.',
    'lead' => 'The passwords of the vault, in the page that asks for them. The extension talks to Cipi inside your computer: there is no account to make, and no cloud.',
    'og' => ['title' => 'Filled in {from your computer}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('passwords-browsers', 'The page that adds the extension to a browser, step by step') ?>
<h2 id="add">Add it</h2>
<p><strong>Passwords</strong> › <strong>In the browsers</strong> lists the ones you have, with the steps for each: Chrome, Chromium, Edge, Brave, Arc, Opera, Vivaldi, Firefox, LibreWolf and Zen. The first time, the browser and Cipi show the same number, and you allow it in Cipi.</p>
<?= callout('<p>It is not in the stores of the browsers yet, so you add it from a folder that Cipi opens for you. Firefox forgets an extension added this way when it closes. Safari only takes extensions that come inside an app of the App Store, so it is not there.</p>') ?>

<h2 id="use">What it does</h2>
<ul>
  <li><strong>Fills in</strong> what you choose, in the page you are on, with its one-time code. It never fills in on its own.</li>
  <li><strong>Offers to keep</strong> a password you typed, or to change the one it has.</li>
  <li><strong>Makes a new one</strong> where a page asks you to choose it.</li>
</ul>
<p>It is fine beside another password manager. It offers a password only to the site it belongs to.</p>

<h2 id="off">One switch</h2>
<p>The switch in the extension, or <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>O</kbd> (<kbd>Alt</kbd> <kbd>⇧</kbd> <kbd>O</kbd>), turns it off. Then nothing of it is in any page, until you turn it on again.</p>

<h2 id="safe">What the browser gets</h2>
<p>Only what you fill in, when you fill it in. The <a href="/docs/vault/">vault</a> stays encrypted in Cipi: if it is locked, the extension asks you to open it there. In Cipi you see which browsers are allowed, and take one off.</p>
<?= guide('guide/passwords-in-browsers.md', 'The whole guide:') ?>
<?php },
];
