<?php

/**
 * Builds desktop.cipi.sh into site/ (what Netlify publishes): the pages of pages/*.php in the layout, the search
 * index, the sitemap, robots.txt, llms.txt and llms-full.txt, the web manifest, and the assets with a version in
 * their address.
 *
 *   php tools/docs-site/build.php
 *
 * No dependency: PHP 8.1 and this folder. The pictures (media.mjs) and the social cards (og.mjs) are made by the
 * Node scripts beside it, and only when they change.
 */

declare(strict_types=1);

const SITE = 'https://desktop.cipi.sh';
const REPO = 'https://github.com/cipi-sh/desktop';

$src = __DIR__;
$root = dirname(__DIR__, 2);
$out = $root.'/site';
define('VERSION', json_decode((string) file_get_contents($root.'/apps/desktop/package.json'), true)['version'] ?? '0.0.0');

require $src.'/helpers.php';

// ------------------------------------------------------------------ assets

$assets = [];
@mkdir($out.'/assets/fonts', 0755, true);
foreach (['site.css', 'site.js', 'tour.js'] as $file) {
    $body = (string) file_get_contents($src.'/assets/'.$file);
    file_put_contents($out.'/assets/'.$file, $body);
    $assets[$file] = '/assets/'.$file.'?v='.substr(sha1($body), 0, 10);
}
foreach (glob($src.'/assets/fonts/*') ?: [] as $font) {
    copy($font, $out.'/assets/fonts/'.basename($font));
}
$films = json_encode(films(), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
file_put_contents($out.'/assets/tours.json', $films."\n");
$assets['tours.json'] = '/assets/tours.json?v='.substr(sha1($films), 0, 10);
// The app of the product tour is made by `npm run tour:build` in apps/desktop: its address changes with what is in it.
$assets['app'] = '/tour/app/index.html';
if (! is_file($out.'/tour/app/index.html')) {
    fwrite(STDERR, "! no site/tour/app: npm run tour:build in apps/desktop\n");
}
$GLOBALS['assets'] = $assets;

// ------------------------------------------------------------------ pages

$pages = [];
foreach (glob($src.'/pages/*.php') ?: [] as $file) {
    $page = require $file;
    $page['file'] = 'tools/docs-site/pages/'.basename($file);
    $pages[$page['path']] = $page;
}

$GLOBALS['docsNav'] = docs_nav($pages);
$GLOBALS['pages'] = $pages;
$search = [];
$full = [];
$modified = [];

foreach ($pages as $path => $page) {
    $GLOBALS['page'] = $page;
    ob_start();
    ($page['body'])();
    $content = (string) ob_get_clean();
    $pages[$path]['picture'] = preg_match('~/img/shots/([a-z0-9-]+?)-dark~', $content, $m) === 1 ? $m[1] : 'sites';
    [$content, $toc] = anchor_headings($content, ($page['layout'] ?? 'docs') === 'docs');
    $page['toc'] = $toc;
    $GLOBALS['page'] = $page;

    ob_start();
    require $src.'/partials/layout.php';
    $html = (string) ob_get_clean();
    // Blank lines out, except inside <pre>, where they are content.
    $html = implode('', array_map(
        static fn (string $part): string => str_starts_with($part, '<pre') ? $part : (preg_replace("/\n\s*\n+/", "\n", $part) ?? $part),
        preg_split('/(<pre\b.*?<\/pre>)/s', $html, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [$html]
    ));

    $target = $path === '/404.html' ? $out.'/404.html' : $out.rtrim($path, '/').'/index.html';
    @mkdir(dirname($target), 0755, true);
    // A page has the date of its last change, not of its last build: the same sources give the same files.
    $before = is_file($target) ? (string) file_get_contents($target) : '';
    $changed = preg_match('/"dateModified":"([\d-]{10})"/', $before, $m) === 1 && str_replace('%%MODIFIED%%', $m[1], $html) === $before ? $m[1] : date('Y-m-d');
    $modified[$path] = $changed;
    file_put_contents($target, str_replace('%%MODIFIED%%', $changed, $html));

    if (($page['index'] ?? true) === true) {
        foreach (sections($content, $page) as $entry) {
            $search[] = $entry;
        }
        $full[] = '# '.html_entity_decode(strip_tags($page['h1'] ?? $page['title']), ENT_QUOTES | ENT_HTML5, 'UTF-8')."\n\nURL: ".SITE.$path."\n\n".($page['description'] ?? '')."\n\n".text_of($content, true);
    }
    echo str_pad($path, 34).' '.number_format(strlen($html) / 1024, 1)." KB\n";
}

// Every link inside the site leads to a page that exists, and every #anchor to an id on it.
$ids = [];
foreach (glob($out.'/{,*/,*/*/}index.html', GLOB_BRACE) ?: [] as $f) {
    $p = '/'.trim(substr(dirname($f), strlen($out)), '/').'/';
    $p = $p === '//' ? '/' : $p;
    preg_match_all('/\sid="([^"]+)"/', (string) file_get_contents($f), $m);
    $ids[$p] = array_flip($m[1]);
}
$broken = 0;
foreach ($ids as $p => $_) {
    $f = $out.rtrim($p, '/').'/index.html';
    preg_match_all('/href="(\/[^"#?]*)?(?:#([^"]+))?"/', (string) file_get_contents($f), $m, PREG_SET_ORDER);
    // …and every guide of the repository to a file that is there.
    preg_match_all('~href="'.preg_quote(REPO, '~').'/(?:blob|tree)/main/([^"#]+)~', (string) file_get_contents($f), $files);
    foreach (array_unique($files[1]) as $file) {
        if (! file_exists($root.'/'.$file)) {
            fwrite(STDERR, "! no such file on {$p}: {$file}\n");
            $broken++;
        }
    }
    foreach ($m as $link) {
        $to = ($link[1] ?? '') === '' ? $p : $link[1];
        if (preg_match('~\.(svg|png|ico|webp|mp4|woff2|txt|xml|json|webmanifest|css|js)$~', $to) || str_starts_with($to, '/img/') || str_starts_with($to, '/og/')) {
            continue;
        }
        if (! isset($ids[$to]) || (isset($link[2]) && $link[2] !== '' && ! isset($ids[$to][$link[2]]))) {
            fwrite(STDERR, "! broken link on {$p}: {$link[0]}\n");
            $broken++;
        }
    }
}

file_put_contents($out.'/search.json', json_encode($search, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

// ------------------------------------------------------------------ sitemap, robots, llms, manifest

$urls = '';
foreach ($pages as $path => $page) {
    if (($page['index'] ?? true) !== true) {
        continue;
    }
    $priority = $path === '/' ? '1.0' : ($path === '/docs/' || $path === '/docs/install/' ? '0.9' : '0.8');
    $urls .= '  <url><loc>'.SITE.$path."</loc><lastmod>{$modified[$path]}</lastmod><priority>{$priority}</priority></url>\n";
}
file_put_contents($out.'/sitemap.xml', "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n{$urls}</urlset>\n");
file_put_contents($out.'/robots.txt', "User-agent: *\nAllow: /\n\nSitemap: ".SITE."/sitemap.xml\n");

$llms = "# Cipi Desktop\n\n> Cipi Desktop is an open-source (MIT) desktop app for PHP developers, for macOS (Apple silicon) and Linux (cipi-sh/desktop). It is a local development environment, and the tools of a project in the same window. The environment: a daemon in Rust serves the projects of a computer on .test names with HTTPS, natively and without containers: PHP 8.2 to 8.6 per site (7.4 to 8.1 as an opt-in), Node.js per site, MySQL, MariaDB, PostgreSQL, Redis, Valkey, MongoDB, Meilisearch, S3 storage and Reverb, mail capture, request insights with N+1 detection, Xdebug, sharing through Cloudflare, ngrok and zrok, LAN access, site processes, and one .cipi.toml per project. Beside it: a wizard that sets up a cloned Laravel or WordPress project, an editor with terminals, an assistant (Claude Code, Codex or Cursor with the account of the user) on one project or on all, a brief, a board of tasks and the docs of each project as text files in its repository, a comparison with what is online and its database without the personal data, security checks of the sites, SSH with SFTP, a database client, an API client that finds OpenAPI files by itself, encrypted passwords and one-time codes, Git, an image editor and a toolbox. It can also run Cipi servers, which is optional. A command, cipi-local, does what the local environment does, and a local MCP server (off until turned on) serves AI agents. No account and no telemetry. It imports from Laravel Herd, Laravel Valet, Lerd, Flock and EnvKit. Based on Yerd by Forjed (MIT). Version ".VERSION.".\n\nA product tour, on the interface of the app with sample projects, is at ".SITE."/tour/.\n\n"
    .'Download the app: '.REPO.'/releases/latest. Without the app, for a server or a terminal: `'.INSTALL.'`. The whole documentation as one text file: '.SITE."/llms-full.txt\n";
foreach (nav_sections() as $section => $paths) {
    $llms .= "\n## {$section}\n\n";
    foreach ($paths as $p) {
        if (isset($pages[$p])) {
            $llms .= '- ['.$pages[$p]['title'].']('.SITE.$p.'): '.($pages[$p]['description'] ?? '')."\n";
        }
    }
}
$llms .= "\n## Elsewhere\n\n- [Source and README](".REPO."): Cipi Desktop on GitHub\n- [Guides](".REPO."/blob/main/docs/README.md): every setting and every command, in the repository\n- [Changelog](".REPO."/blob/main/CHANGELOG.md)\n- [Cipi](https://cipi.sh/): the self-hosted deploy platform for the servers these projects go to\n- [Yerd](https://github.com/forjedio/yerd): the project Cipi Desktop is based on\n";
file_put_contents($out.'/llms.txt', $llms);
file_put_contents($out.'/llms-full.txt', preg_replace('/[ \t]+$/m', '', '# Cipi Desktop '.VERSION." — the documentation\n\nSource: ".SITE."/\n\n".implode("\n\n---\n\n", $full)."\n"));

file_put_contents($out.'/site.webmanifest', json_encode([
    'name' => 'Cipi Desktop',
    'short_name' => 'Cipi Desktop',
    'description' => 'Your PHP projects on .test, and everything beside them, in one window.',
    'start_url' => '/',
    'display' => 'standalone',
    'background_color' => '#f2f4f1',
    'theme_color' => '#0d1310',
    'icons' => [
        ['src' => '/icon-192.png', 'sizes' => '192x192', 'type' => 'image/png'],
        ['src' => '/icon-512.png', 'sizes' => '512x512', 'type' => 'image/png'],
        ['src' => '/icon-maskable.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'],
    ],
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)."\n");

// The social cards og.mjs draws: one per page.
$cards = [];
foreach ($pages as $path => $page) {
    $cards[] = ['slug' => og_slug($path), 'title' => $page['og']['title'] ?? $page['title'], 'kicker' => $page['og']['kicker'] ?? 'Cipi Desktop', 'path' => $path, 'picture' => $page['picture'] ?? 'sites'];
}
@mkdir($out.'/og', 0755, true);
file_put_contents($src.'/og-cards.json', json_encode($cards, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)."\n");

echo "\n".count($pages).' pages, '.count($search).' search entries'.($broken ? ", {$broken} broken links" : '')." → site/\n";
exit($broken ? 1 : 0);
