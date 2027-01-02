// One 1200×630 social card per page (site/og/<slug>.png), from og-cards.json (written by build.php).
//
//   cd tools/docs-site && node og.mjs [slug …] [--chrome=/path/to/chrome]
//
// The part of a title in {braces} is lime. Run it after php build.php when a title changed.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const cards = JSON.parse(await readFile(join(here, 'og-cards.json'), 'utf8')).filter(c => c.path !== '/404.html' && (!only.length || only.includes(c.slug)));
const chrome = process.argv.find(a => a.startsWith('--chrome='))?.slice(9);
const font = async f => `data:font/woff2;base64,${(await readFile(join(here, 'assets/fonts', f))).toString('base64')}`;
const [sans, mono] = await Promise.all([font('SchibstedGrotesk.woff2'), font('JetBrainsMono.woff2')]);
const logo = await readFile(join(root, 'site/brand/cipi-desktop-mark-dark.svg'), 'utf8');
const shot = async name => `data:image/webp;base64,${(await readFile(join(root, `site/img/shots/${name}-dark-1080.webp`))).toString('base64')}`;
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const html = async card => `<!DOCTYPE html><html><head><style>
@font-face { font-family: Sans; src: url(${sans}) format('woff2'); font-weight: 400 900; }
@font-face { font-family: Mono; src: url(${mono}) format('woff2'); font-weight: 100 800; }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; background: #0d1310; color: #f2f4f1; font-family: Sans, sans-serif; position: relative; }
.shot { position: absolute; left: 736px; top: 96px; width: 780px; border-radius: 10px; overflow: hidden; border: 1px solid #34413a; }
.shot img { display: block; width: 100%; }
.text { position: absolute; left: 72px; top: 64px; width: 616px; }
.brand { display: flex; align-items: center; gap: 16px; font-size: 32px; font-weight: 800; letter-spacing: -0.03em; }
.brand svg { width: 52px; height: 52px; }
.kicker { margin-top: 76px; font: 500 20px Mono, monospace; color: #8e9c93; }
h1 { margin-top: 20px; font-size: ${((t) => t.length > 40 ? 54 : t.length > 30 ? 62 : 70)(card.title.replace(/[{}]/g, ''))}px; line-height: 1.04; letter-spacing: -0.035em; font-weight: 800; }
h1 b { color: #a3e635; font-weight: 800; }
.url { position: absolute; left: 72px; bottom: 56px; font: 500 20px Mono, monospace; color: #8e9c93; }
.bar { position: absolute; left: 0; bottom: 0; width: 100%; height: 10px; background: #84cc16; }
</style></head><body>
<div class="shot"><img src="${await shot(card.picture)}"></div>
<div class="text"><div class="brand">${logo}<span>Cipi Desktop</span></div>
<div class="kicker">${esc(card.kicker)}</div>
<h1>${esc(card.title).replace(/\{(.+?)\}/g, '<b>$1</b>')}</h1></div>
<div class="url">desktop.cipi.sh${card.path === '/' ? '' : esc(card.path)}</div><div class="bar"></div></body></html>`;

await mkdir(join(root, 'site/og'), { recursive: true });
const browser = await chromium.launch(chrome ? { executablePath: chrome, args: ['--no-sandbox'] } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const card of cards) {
  await page.setContent(await html(card), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await writeFile(join(root, 'site/og', `${card.slug}.png`), await page.screenshot({ type: 'png' }));
  process.stdout.write(`${card.slug} `);
}
await browser.close();
console.log(`\n${cards.length} cards → site/og/`);
