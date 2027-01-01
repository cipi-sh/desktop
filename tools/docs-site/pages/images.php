<?php

return [
    'path' => '/docs/images/',
    'title' => 'Images',
    'description' => 'Edit and lighten the pictures of your sites in Cipi Desktop: remove a background, crop, colours, effects, WebP and AVIF, one or many at once. They never leave your computer.',
    'lead' => 'A product without its background, a header that weighs a tenth, an icon for the site. The pictures never leave your computer.',
    'og' => ['title' => 'Lighter, cropped, {cut out}', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= film('images') ?>
<h2 id="edit">Edit one</h2>
<p>Drop it on the page, paste it, or open it from a site. PNG, JPEG, WebP, GIF, SVG, ICO and BMP; AVIF, HEIC and TIFF where the system reads them.</p>
<?= table(['', ''], [
    ['<strong>Adjust</strong>', '<strong>Enhance it</strong> does everything by itself; or light, colour and sharpness, one by one'],
    ['<strong>Effects</strong>', 'Black and white, sepia, two colours, vignette, grain, pixels'],
    ['<strong>Crop</strong>', 'Free or in a shape; turn, mirror, tilt'],
    ['<strong>Cut out</strong>', 'The background, a colour, or what you brush; round corners'],
]) ?>
<p>Every step can be undone, and the file changes only when you save. <strong>Remove the background</strong> downloads what it needs the first time, 4.4 MB, and from then on works on this computer.</p>

<h2 id="save">Save it lighter</h2>
<p>Choose WebP, AVIF, JPEG, PNG or ICO, and the page shows at once what it weighs and how it looks. It can make the smaller copies for phones too, give you the <code>&lt;img&gt;</code> that uses them, and change the name of the file in the code of the site.</p>

<h2 id="many">Many at once</h2>
<?= shot('images-site', 'The pictures of a site, the heaviest first, with a button to make them lighter') ?>
<p>The page of a site lists its pictures with the heaviest first. <strong>Make the heavy ones lighter</strong> takes those over 300 KB. What would not get smaller is left as it is.</p>
<?= callout('<p>WordPress keeps the names of its uploads in the database: save those as the same kind of file.</p>') ?>
<?= guide('guide/images.md', 'The whole guide:') ?>
<?php },
];
