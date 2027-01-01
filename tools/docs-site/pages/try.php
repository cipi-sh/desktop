<?php

return [
    'path' => '/try/',
    'title' => 'Try it in the browser',
    'seo_title' => 'Try Cipi Desktop in the browser',
    'description' => 'Cipi Desktop running in this page on made-up projects: short films that play on the app itself, and the mouse is yours whenever you want it. Nothing to install.',
    'layout' => 'try',
    'og' => ['title' => 'Try it {before you install it}', 'kicker' => 'The app, in the browser'],
    'body' => function () { ?>
<section class="try">
  <div class="try-head">
    <h1>Try it, before you install it</h1>
    <p>This is the app, on made-up projects. Watch one of the films, or take the mouse whenever you like.</p>
  </div>
  <?= player(array_keys(films()), ['id' => 'player', 'class' => 'tour-tall']) ?>
  <div class="try-foot">
    <p>What is missing here is your computer: in this page no PHP runs, no server answers, and the assistant repeats a part it has learnt. Installed, it is all real, and on your own files.</p>
    <div class="hero-cta"><a class="btn btn-primary" href="<?= REPO ?>/releases/latest"><?= icon('download') ?>Download</a><a class="btn btn-ghost" href="/docs/install/">How to install it</a></div>
  </div>
</section>
<?php },
];
