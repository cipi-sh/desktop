<?php

return [
    'path' => '/docs/doctor/',
    'title' => 'When something is wrong',
    'nav' => 'Doctor',
    'description' => 'A .test site does not open, the certificate is not trusted, a port is taken: Doctor in Cipi Desktop says what is wrong and gives the command that fixes it.',
    'lead' => 'Doctor checks the service, the ports, the names, the certificates and PHP, and answers with what to do.',
    'og' => ['title' => 'What is wrong, {and the fix}', 'kicker' => 'Docs · See what happens'],
    'body' => function () { ?>
<?= shot('doctor', 'Doctor: a service that is not running, an update of PHP, and the three permissions of the system') ?>
<?= term([
    ['c' => 'cipi-local doctor'],
    ['o' => [['⚠ ', 'warn'], 'Privileged ports not bound'], 'd' => 500],
    ['o' => [['    → sudo cipi-local elevate ports', 'accent']]],
    ['o' => [['⚠ ', 'warn'], 'Local CA not trusted'], 'd' => 200],
    ['o' => [['    → sudo cipi-local elevate trust', 'accent']]],
    ['o' => [['⚠ ', 'warn'], 'Resolver not installed'], 'd' => 200],
    ['o' => [['    → sudo cipi-local elevate resolver', 'accent']]],
    ['c' => 'sudo cipi-local elevate'],
    ['o' => [['# trust, names and ports, in one go', 'dim']], 'd' => 700],
], ['title' => 'A computer where the last step was skipped']) ?>
<p>What Cipi can repair without your password, <code>cipi-local doctor fix</code> repairs. In the app it is <strong>Run safe fixes</strong>.</p>

<h2 id="open">The site does not open</h2>
<h3 id="not-found">“Server not found”</h3>
<p>The name <code>.test</code> does not lead here. <code>sudo cipi-local elevate resolver</code> sends it to Cipi. If a VPN or a company tool manages your DNS, it may take the setting back: meanwhile, <code>http://localhost:8080/~shop.test</code> works without it.</p>
<h3 id="other-server">Another page answers, or none</h3>
<p>Apache, nginx, Herd or Valet has ports 80 and 443. Doctor says so. Stop it, then <code>sudo cipi-local elevate ports</code>.</p>
<h3 id="certificate">“Your connection is not private”</h3>
<p>The browser does not know Cipi’s certificates yet. See <a href="/docs/https/#browsers">Firefox, and the browsers of Linux</a>.</p>
<h3 id="404">Cipi’s own 404</h3>
<p>The name arrives, and no site has it. A subdomain has to be <a href="/docs/sites/#domains">added to its site</a>; <code>cipi-local sites</code> lists what is there.</p>

<h2 id="php">PHP does not answer</h2>
<p>Doctor names the version whose workers stopped, and starts them again. The log says why:</p>
<?= code("cipi-local php --help          # the log and the settings of a version\ncipi-local restart daemon      # last resort: a moment without sites") ?>

<h3 id="other-php"><code>php</code> is another version than you expect</h3>
<p><code>cipi-local use</code>, in the same folder, says which one runs and why. If it is another tool’s, <a href="/docs/php/#first">put Cipi’s first</a>.</p>

<h2 id="report">Still stuck</h2>
<p>Open an <a href="<?= REPO ?>/issues">issue</a> with the output of <code>cipi-local status</code> and <code>cipi-local doctor</code>. Look them over first: they hold the names of your sites and of your account.</p>
<?= guide('guide/diagnostics.md', 'Every check, one by one:') ?>
<?php },
];
