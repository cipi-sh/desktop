<?php

/**
 * The clips of the site: short scenes played over the pictures of site/img/shots/ (assets/site.js).
 *
 * A shot: img (the picture), cam [scale, focus x, focus y] (the camera: 1 shows the whole width, the focus is a
 * fraction of the picture that the stage centres on), cur [x, y] (where the cursor goes, fractions of the picture,
 * or null), click (the cursor clicks), cap (the caption), ms (how long it lasts).
 *
 * The pictures come from shots.mjs: when one is taken again and its layout moves, check the clips that use it.
 */

return [
    'sites' => [
        'title' => 'A folder of projects',
        'sub' => 'Each one on its own address',
        'shots' => [
            ['img' => 'sites', 'cam' => [1.1, .55, .35], 'cur' => [.32, .22], 'cap' => 'Point Cipi at the folder you keep your projects in: each one is a site.', 'ms' => 3000],
            ['img' => 'sites', 'cam' => [1.5, .72, .4], 'cur' => [.79, .23], 'cap' => 'Laravel, Symfony, WordPress, Statamic: found by themselves, with the right web root.', 'ms' => 3400],
            ['img' => 'site', 'cam' => [1.55, .78, .34], 'cur' => [.955, .315], 'click' => true, 'cap' => 'One PHP for each site. This one follows 8.4, that one still needs 7.4.', 'ms' => 3400],
            ['img' => 'site', 'cam' => [1.55, .78, .42], 'cur' => [.955, .445], 'click' => true, 'cap' => 'HTTPS is a switch: the browser trusts the certificate.', 'ms' => 2800],
        ],
    ],
    'new' => [
        'title' => 'A new project',
        'sub' => 'Laravel, WordPress and others',
        'shots' => [
            ['img' => 'sites', 'cam' => [1.3, .8, .2], 'cur' => [.945, .032], 'click' => true, 'cap' => 'Nothing to install first: New site…', 'ms' => 2200],
            ['img' => 'new-site', 'cam' => [1.55, .5, .3], 'cur' => [.36, .26], 'click' => true, 'cap' => '…then what it starts from. Laravel in PHP, Rust or Go; WordPress with its administrator ready.', 'ms' => 3600],
            ['img' => 'new-site', 'cam' => [1.55, .5, .66], 'cur' => [.35, .778], 'click' => true, 'cap' => 'Its name, its folder, its PHP. What is missing is installed on the way.', 'ms' => 3200],
        ],
    ],
    'insights' => [
        'title' => 'The slow request',
        'sub' => 'N+1 and the rest, found for you',
        'shots' => [
            ['img' => 'insights', 'cam' => [1.2, .6, .4], 'cur' => [.38, .32], 'cap' => 'Record a site: every request is timed, and nothing changes in its code.', 'ms' => 3000],
            ['img' => 'insights-issues', 'cam' => [1.4, .6, .32], 'cur' => [.3, .295], 'cap' => 'The queries that repeat, that wait, that read the whole table.', 'ms' => 3200],
            ['img' => 'insights-requests', 'cam' => [1.6, .72, .6], 'cur' => [.63, .625], 'cap' => 'Inside one request: 48 times the same query, from the same line.', 'ms' => 3400],
            ['img' => 'insights-issues', 'cam' => [1.7, .8, .22], 'cur' => [.913, .23], 'click' => true, 'cap' => 'Fix it yourself, or copy it for the agent that writes with you.', 'ms' => 3000],
        ],
    ],
    'services' => [
        'title' => 'Databases without Docker',
        'sub' => 'MySQL, PostgreSQL, Redis and others',
        'shots' => [
            ['img' => 'add-service', 'cam' => [1.3, .5, .42], 'cur' => null, 'cap' => 'Pick a service, its version and its port. It runs as you, on this computer only.', 'ms' => 3200],
            ['img' => 'services', 'cam' => [1.6, .8, .42], 'cur' => [.855, .518], 'click' => true, 'cap' => 'The lines of the .env are ready, database included.', 'ms' => 3000],
            ['img' => 'services', 'cam' => [1.5, .62, .3], 'cur' => [.657, .24], 'click' => true, 'cap' => 'Create, import, back up; take a snapshot before a migration you do not trust.', 'ms' => 3400],
        ],
    ],
    'mail' => [
        'title' => 'Mail that stays here',
        'sub' => 'Caught before it reaches anyone',
        'shots' => [
            ['img' => 'mail', 'cam' => [1.15, .6, .45], 'cur' => [.34, .185], 'cap' => 'What your sites send lands in Cipi, not in the inbox of a customer.', 'ms' => 3000],
            ['img' => 'mail', 'cam' => [1.5, .72, .3], 'cur' => [.82, .252], 'cap' => 'Read it as they would, attachments too. Images from elsewhere wait for you.', 'ms' => 3400],
        ],
    ],
    'show' => [
        'title' => 'Show it to someone',
        'sub' => 'A public link, or a phone on the Wi-Fi',
        'shots' => [
            ['img' => 'share', 'cam' => [1.2, .62, .34], 'cur' => [.9, .032], 'click' => true, 'cap' => 'A public link through Cloudflare, ngrok or zrok, with a password if you want one.', 'ms' => 3400],
            ['img' => 'lan', 'cam' => [1.35, .68, .74], 'cur' => [.37, .8], 'cap' => 'Or a code to scan: the site opens on the phone beside you.', 'ms' => 3200],
        ],
    ],
];
