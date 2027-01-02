<?php

return [
    'path' => '/tour/',
    'title' => 'Product tour',
    'seo_title' => 'Product tour: Cipi Desktop, chapter by chapter',
    'description' => 'The product tour of Cipi Desktop in twenty-two short chapters, from a new project to what is online. It plays on the app itself, and you can stop it and explore at any moment.',
    'layout' => 'tour',
    'og' => ['title' => 'Cipi Desktop, {chapter by chapter}', 'kicker' => 'Product tour'],
    'body' => function () { ?>
<section class="tour-page">
  <div class="tour-head">
    <h1>Product tour</h1>
    <p>Twenty-two short chapters, from a new project to what is online. Stop at any moment, and explore on your own.</p>
  </div>
  <?= player([
      'Start' => ['new', 'setup', 'services'],
      'Build' => ['code', 'agent', 'local-ai', 'mcp', 'plan', 'docs'],
      'Look inside' => ['watch', 'slow', 'mail', 'database', 'diagram', 'api'],
      'Go online' => ['git', 'online', 'ssh', 'share', 'security'],
      'And every day' => ['images', 'toolbox'],
  ], ['id' => 'player', 'class' => 'tour-tall']) ?>
  <div class="tour-foot">
    <p>The tour runs on the interface of the app with sample projects: no PHP runs here, no server answers, and the assistant has its lines written. Installed, it is all real, and on your own files.</p>
    <div class="hero-cta"><a class="btn btn-primary" href="<?= REPO ?>/releases/latest"><?= icon('download') ?>Download</a><a class="btn btn-ghost" href="/docs/install/">How to install it</a></div>
  </div>
</section>
<?php },
];
