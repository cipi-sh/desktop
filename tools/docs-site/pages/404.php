<?php

return [
    'path' => '/404.html',
    'title' => 'Page not found',
    'description' => 'This page is not on desktop.web.ap.it. The docs, the installation and the search are one click away.',
    'layout' => 'plain',
    'index' => false,
    'body' => function () { ?>
<section class="hero" style="min-height:62vh">
  <div class="wrap">
    <h1 style="font-size:clamp(2.6rem,6vw,4.6rem)">No site here.<span class="line2 mark">Nothing is parked at this address.</span></h1>
    <p class="lede">It moved, or it never existed.</p>
    <div class="hero-cta">
      <a class="btn btn-primary" href="/docs/">Read the docs <?= icon('arrow') ?></a>
      <a class="btn btn-ghost" href="/">Home</a>
      <button type="button" class="btn btn-ghost" data-search><?= icon('search') ?> Search</button>
    </div>
  </div>
</section>
<?php },
];
