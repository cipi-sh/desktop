<?php

return [
    'path' => '/docs/mail/',
    'title' => 'Mail',
    'description' => 'Cipi Desktop catches every email your local projects send, with nothing to install: read the HTML, the text, the headers and the attachments. Nothing goes out.',
    'lead' => 'The password reset, the invoice, the “order shipped”: they end up here, and never in the inbox of a customer.',
    'og' => ['title' => 'Mail that {never leaves}', 'kicker' => 'Docs · Behind them'],
    'body' => function () { ?>
<?= shot('mail', 'A captured order confirmation, with its attachment and the tabs for HTML, text and headers') ?>
<h2 id="connect">Point the project at it</h2>
<?= code("MAIL_MAILER=smtp\nMAIL_HOST=127.0.0.1\nMAIL_PORT=2525\nMAIL_ENCRYPTION=null", 'dotenv') ?>
<p>It is on from the start: no user, no password, no encryption. Whatever can send mail to a port works, in any language. The page has the same lines under <strong>Setup</strong>.</p>

<h2 id="read">Read it</h2>
<p>As a customer would, or as a developer: the HTML, its source, the plain text and the headers, each in a tab. Attachments open. <strong>Light</strong> and <strong>Dark</strong> show how the message looks in both.</p>
<p>Images that come from elsewhere are blocked until you load them, so opening a message tells nobody; those of your own <code>.test</code> sites show at once.</p>
<p>The number of unread ones is in the sidebar and in the menu bar. The mailbox can have a window of its own, to keep beside the browser.</p>

<h2 id="terminal">In the terminal, or in a test</h2>
<?= term([
    ['c' => 'cipi-local mail list'],
    ['o' => 'ID      FROM                        SUBJECT', 'd' => 300],
    ['o' => '000003  Example <hi@example.com>    Password Reset'],
    ['o' => '000002  shop@acme.test              Your order shipped'],
    ['c' => 'cipi-local mail show 000003'],
    ['o' => 'From:    Example <hi@example.com>', 'd' => 300],
    ['o' => 'To:      you@app.test'],
    ['o' => 'Subject: Password Reset'],
    ['o' => ''],
    ['o' => 'Your OTP is 416063.'],
], ['title' => 'Mail']) ?>
<p>With <code>--json</code> a script can read them. <code>cipi-local mail clear</code> empties the box.</p>
<?= guide('guide/mail.md', 'The whole guide:') ?>
<?php },
];
