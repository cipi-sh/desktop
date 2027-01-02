<?php

return [
    'path' => '/docs/vault/',
    'title' => 'Passwords and codes',
    'nav' => 'Passwords',
    'description' => 'An encrypted vault in Cipi Desktop for passwords, tokens, one-time codes, SSH keys and databases, by project. One file on your computer, sent nowhere.',
    'lead' => 'The passwords of a client, the codes of their second factor, the key of their server: together, by project, in one encrypted file that stays on your computer.',
    'og' => ['title' => 'Everything about a client, {locked}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= shot('vault', 'A password in the vault, with its two one-time codes, beside the list of the project') ?>
<h2 id="keep">What it keeps</h2>
<p><strong>Passwords</strong>, in the left column, is the vault of Cipi. It keeps passwords, tokens with the day they expire, notes, one-time codes, <a href="/docs/ssh/">SSH connections</a> and keys, <a href="/docs/database-client/">databases</a>: the last two have an area of their own, and their passwords are here. Each one can have a project, a folder, tags and fields of yours. A <strong>project</strong> gathers what belongs to one job, and you can export it on its own to hand it over.</p>

<h2 id="codes">One-time codes</h2>
<p>Paste the key a site shows beside its QR code, or the <code>otpauth://</code> link, and the code of the second factor is there under the password. More than one if you need: another account, the root user of a cloud.</p>

<h2 id="browsers">In the browser</h2>
<p>An <a href="/docs/passwords/">extension</a> fills them in, and keeps the new ones, in Chrome, Edge, Brave, Firefox and others.</p>

<h2 id="lock">The lock</h2>
<p>Without a master password the vault opens for whoever uses your account: its key is in the macOS Keychain, or in the keyring of your Linux desktop. <strong>Security</strong> › <strong>Set a master password</strong> makes it ask, when Cipi starts, when you have been away, when the computer sleeps.</p>
<?= callout('<p><strong>If you forget the master password, what is in the vault is lost.</strong> Nobody can reset it, because nobody else has it.</p>', 'warn') ?>

<h2 id="import">Bring yours</h2>
<p><strong>Import &amp; export</strong> reads 1Password, Bitwarden and Vaultwarden, LastPass, KeePass and KeePassXC, Dashlane, Proton Pass, NordPass, the browsers, any CSV, and your <code>~/.ssh/config</code>. You see what is new before anything is saved. A server with Cipi brings its own passwords in with <a href="/docs/cipi-links/">one link</a>.</p>
<p>Delete the exported file afterwards: it is plain text.</p>

<h2 id="backup">Take a copy</h2>
<p>There is no cloud, so <strong>there is no other copy</strong> unless you make one. A backup is encrypted with a password you choose for it; keep it somewhere else.</p>

<h2 id="how">How it is encrypted</h2>
<p>XChaCha20-Poly1305 with a random key; the master password locks that key through Argon2id. The code is <a href="<?= REPO ?>/tree/main/crates/cipi-vault">open to read</a>.</p>
<?= guide('guide/vault.md', 'The whole guide:') ?>
<?php },
];
