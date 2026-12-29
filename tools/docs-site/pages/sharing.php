<?php

return [
    'path' => '/docs/sharing/',
    'title' => 'Share a site',
    'nav' => 'A public link',
    'description' => 'Give a local .test site a public HTTPS link through Cloudflare, ngrok or zrok, with a password, a stable address on your domain and webhooks that arrive.',
    'lead' => 'The client wants to see it, or Stripe wants to call it. Give the site a public address for as long as it takes.',
    'og' => ['title' => 'A link to {your laptop}', 'kicker' => 'Docs · Show it'],
    'body' => function () { ?>
<?= term([
    ['c' => 'cipi-local install tool cloudflared'],
    ['c' => 'cipi-local tunnel share shop'],
    ['bar' => 'Cloudflare', 'ms' => 1500],
    ['o' => [['https://calm-river-1234.trycloudflare.com', 'accent']]],
    ['c' => "cipi-local tunnel password shop 's3cret'"],
    ['c' => 'cipi-local tunnel stop shop'],
], ['title' => 'A public link']) ?>
<p>No account, nothing to open on the router. Or <strong>Share</strong> in the app, which shows the code to scan as well.</p>
<?= shot('share', 'The Share page: six links over Cloudflare, ngrok and zrok, some with a password') ?>

<h2 id="providers">Through whom</h2>
<?= table(['', 'What it takes', 'Good for'], [
    ['<strong>Cloudflare</strong>, quick link', 'Nothing', 'Showing something now. The address changes every time'],
    ['<strong>Cloudflare</strong>, your domain', 'An account with the domain on it', 'An address that stays, such as <code>demo.example.com</code>'],
    ['<strong>ngrok</strong>', 'Its token', 'A fixed address, also on the free plan'],
    ['<strong>zrok</strong>', 'Its token', 'An open-source service, which you can host'],
]) ?>
<p>A site can have several at once. Tokens are typed once, under <strong>Providers</strong>.</p>

<h2 id="password">Mind who can see it</h2>
<ul>
  <li><strong>Anyone with the link gets in</strong>, unless you set a password. The browser asks for it; any username is fine.</li>
  <li>Stop it when you are done. Quick links do not come back by themselves when Cipi restarts.</li>
</ul>

<h2 id="app">Before you send it</h2>
<ul>
  <li><strong>Build the frontend</strong>, with <code>npm run build</code>. The Vite server stays on your computer, and without it the page arrives without its style.</li>
  <li><strong>The pages you keep for yourself</strong>, Debugbar or Telescope, become public, because every visitor seems to come from your computer. Turn them off, or set a password.</li>
  <li><strong>Links inside mail and jobs</strong> still say <code>shop.test</code>: they come from <code>APP_URL</code>.</li>
</ul>
<p>The rest takes care of itself: Laravel gets the public address and HTTPS with nothing to configure, and WordPress is told its new name for those visits only.</p>
<?= guide('guide/sharing.md', 'Your own domain, limits, webhooks:') ?>
<?php },
];
