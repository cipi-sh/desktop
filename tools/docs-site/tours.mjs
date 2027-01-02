// Plays every chapter of the product tour and says which step does not find what it looks for: for when a screen of the app
// changes. The app in the browser (npm run tour:build in apps/desktop) and the site (php build.php) have to be built first.
//
//   node tools/docs-site/tours.mjs [name …] [--phone] [--pictures=folder]
//
// --chrome=/path/to/chrome uses that browser in place of Playwright's, as in og.mjs.

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const chrome = process.argv.find((a) => a.startsWith('--chrome='))?.slice(9);
const site = join(dirname(fileURLToPath(import.meta.url)), '../../site');
const args = process.argv.slice(2);
const phone = args.includes('--phone');
const pictures = args.find((a) => a.startsWith('--pictures='))?.slice(11);
const films = JSON.parse(await readFile(join(site, 'assets/tours.json'), 'utf8'));
const names = args.filter((a) => !a.startsWith('--'));
if (pictures) await mkdir(pictures, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
  try {
    const body = await readFile(join(site, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch(chrome ? { executablePath: chrome, args: ['--no-sandbox'] } : {});
const queue = names.length ? names : Object.keys(films);
let wrong = 0;
const play = async () => {
  for (let name; (name = queue.shift()); ) {
    const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone });
    const said = [];
    page.on('pageerror', (e) => said.push(e.message));
    page.on('console', (m) => m.type() === 'warning' && /step \d+/.test(m.text()) && said.push(m.text()));
    await page.goto(`${base}/tour/?chapter=${name}`);
    const count = films[name].steps.length;
    for (let i = 0; i < count; i++) {
      const at = () => page.evaluate(() => { const p = [...globalThis.__tours.values()][0]; return [p.state, p.step]; });
      const until = Date.now() + 40_000;
      // A picture when the step is nearly over.
      let state;
      do { await page.waitForTimeout(100); state = await at(); } while (!(state[0] === 'playing' && state[1] === i) && state[0] !== 'done' && Date.now() < until);
      if (state[0] !== 'playing') break;
      await page.waitForTimeout(Math.max(300, films[name].steps[i].ms - 500));
      if (pictures) await page.locator('.tour-box').screenshot({ path: join(pictures, `${name}-${i + 1}.png`) });
    }
    await page.waitForFunction(() => [...globalThis.__tours.values()][0].state === 'done', null, { timeout: 30_000 }).catch(() => said.push('it does not end'));
    console.log(said.length ? `✗ ${name}\n  ${said.join('\n  ')}` : `✓ ${name}`);
    wrong += said.length ? 1 : 0;
    await page.close();
  }
};
await Promise.all([play(), play(), play(), play()]);
await browser.close();
server.close();
process.exit(wrong ? 1 : 0);
