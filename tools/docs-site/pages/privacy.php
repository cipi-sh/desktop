<?php

return [
    'path' => '/docs/privacy/',
    'title' => 'Privacy and security',
    'description' => 'Cipi Desktop has no account and no telemetry. What stays on your computer, what is downloaded and from where, and what to mind on a shared network.',
    'lead' => 'No account, no telemetry, no cloud of ours. Here is what leaves your computer, and when.',
    'og' => ['title' => 'No account. {No telemetry.}', 'kicker' => 'Docs · Under the hood'],
    'body' => function () { ?>
<h2 id="stays">What stays here</h2>
<p>Your projects, the databases, the captured mail, the requests that Insights records, your passwords, also the ones an <a href="/docs/passwords/">extension</a> fills in: all of it is in files on your disk. The app does not report what you do, nor how often, to anybody.</p>

<h2 id="leaves">What goes out</h2>
<?= table(['When', 'To whom'], [
    ['It looks for a new version of itself, every few hours', 'GitHub'],
    ['You install PHP, a service or a tool, or it looks for their updates', 'GitHub, nodejs.org, go.dev, getcomposer.org, npm, MongoDB, ngrok'],
    ['You share a site', 'Cloudflare, ngrok or zrok, whichever you chose: the visits pass through them'],
    ['You write to <a href="/docs/assistant/">an assistant</a>', 'The company that makes it, with your account: what you write, and the files it reads'],
    ['You get a <a href="/docs/local-models/">model for this computer</a>', 'GitHub, for Ollama, and the library of Ollama. What you then write to it goes to nobody'],
    ['You check a project, or turn on the watch of <a href="/docs/security/">Security</a>', 'osv.dev, Packagist, php.net, endoflife.date and WordPress.org, with the names and versions of its packages'],
    ['You send a request from <a href="/docs/api/">API</a>', 'The address you wrote'],
    ['You use a tool of the <a href="/docs/toolbox/">toolbox</a> that looks something up', 'The one written under its title'],
    ['You connect a server', 'That server, and nobody else'],
]) ?>
<p>Behind a company proxy, <strong>Settings</strong> › <strong>Network proxy</strong>, or <code>cipi-local network proxy --help</code>.</p>

<h2 id="checked">What it downloads is checked</h2>
<p>Cipi and PHP are signed, by us and by Forjed, who builds it: a file with the wrong signature or the wrong sum is not installed. Ollama has to be the very file its makers published. On macOS the app is notarized by Apple.</p>

<h2 id="secrets">Where secrets are</h2>
<ul>
  <li>The <a href="/docs/vault/">vault</a> is encrypted, with its key in the keychain of your system or behind your master password.</li>
  <li>The key of the <a href="/docs/https/">certificate authority</a> is readable by you alone. Keep it so: whoever has it can pretend to be any site to your browser.</li>
  <li>The local databases have <strong>no password</strong>, and answer to this computer only.</li>
</ul>

<h2 id="network">On a network that is not yours</h2>
<p>Nothing here answers to other computers unless you turn on <a href="/docs/lan/">LAN</a> or <a href="/docs/sharing/">share</a> a site. Both show in the sidebar while they are on. Turn them off before you sit down in a café.</p>

<h2 id="report">You found a hole</h2>
<p>Please write to us before you write about it: <a href="<?= REPO ?>/security/advisories/new">open a private report</a> on GitHub.</p>
<?php },
];
