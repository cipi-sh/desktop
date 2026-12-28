// The pictures of the site, from the ones that scripts/screenshots/shoot.mjs leaves in .shots:
//
//   site/img/shots/<name>-<theme>.webp        full size (2624 wide), what the clips zoom into and the lightbox opens
//   site/img/shots/<name>-<theme>-1080.webp   1080 wide, what a page shows on a phone or in a narrow column
//
// and the icons of the site from site/brand/cipi-desktop-icon.svg. Run it when a picture or the icon changed, then
// php build.php:
//
//   cd tools/docs-site && npm install && node media.mjs [name …] [--force]

import { readdir, mkdir, stat, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const src = join(root, 'tools/docs-site/.shots');
const site = join(root, 'site');
const out = join(site, 'img/shots');
await mkdir(out, { recursive: true });

const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const force = process.argv.includes('--force');
const newer = async (a, b) => { try { return (await stat(a)).mtimeMs > (await stat(b)).mtimeMs; } catch { return true; } };

const files = (await readdir(src).catch(() => [])).filter(f => f.endsWith('.png')).sort();
let n = 0;
await Promise.all(files.map(async file => {
    const name = file.replace(/\.png$/, '');
    if (only.length && !only.includes(name.replace(/-(light|dark)$/, ''))) return;
    const pic = join(src, file);
    const full = join(out, `${name}.webp`);
    if (!force && !(await newer(pic, full))) return;
    await sharp(pic).webp({ quality: 82, effort: 5 }).toFile(full);
    await sharp(pic).resize({ width: 1080 }).webp({ quality: 80, effort: 5 }).toFile(join(out, `${name}-1080.webp`));
    n++;
}));
console.log(`${n} pictures → site/img/shots/`);

// The icons: the tile of the brand at every size a browser or a phone asks for.
const svg = await readFile(join(site, 'brand/cipi-desktop-icon.svg'));
for (const [file, size, pad] of [['apple-touch-icon.png', 180, 0], ['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['icon-maskable.png', 512, 0.12]]) {
    const inner = Math.round(size * (1 - pad * 2));
    let icon = sharp(svg, { density: 300 }).resize(inner, inner);
    if (pad) icon = sharp({ create: { width: size, height: size, channels: 4, background: '#0d1310' } }).composite([{ input: await icon.png().toBuffer(), gravity: 'center' }]);
    await writeFile(join(site, file), await icon.png().toBuffer());
}
// favicon.ico: a 32×32 PNG in an ICO container, what old browsers and some crawlers ask for.
const png32 = await sharp(svg, { density: 300 }).resize(32, 32).png().toBuffer();
const head = Buffer.alloc(22);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
head.writeUInt8(32, 6); head.writeUInt8(32, 7); head.writeUInt8(0, 8); head.writeUInt8(0, 9);
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png32.length, 14); head.writeUInt32LE(22, 18);
await writeFile(join(site, 'favicon.ico'), Buffer.concat([head, png32]));
console.log('icons → site/');
