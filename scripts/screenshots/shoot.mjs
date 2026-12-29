#!/usr/bin/env node
// Takes the pictures of the README and the guides, light and dark, from the
// interface running on made-up data. See README.md here.
//
//   node scripts/screenshots/shoot.mjs            all of them
//   node scripts/screenshots/shoot.mjs sites ssh  only those
//
// `--shots=<file>` takes the ones of another list, and `--out=<folder>` puts them
// elsewhere: the site of tools/docs-site has its own.

import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const here = (path, fallback) => (path ? pathToFileURL(resolve(path)) : new URL(fallback, import.meta.url));

const { SHOTS } = await import(here(flag("shots"), "./shots.mjs"));

const desktop = new URL("../../apps/desktop/", import.meta.url);
const out = flag("out") ? pathToFileURL(`${resolve(flag("out"))}/`) : new URL("../../docs/screenshots/", import.meta.url);
const need = createRequire(new URL("package.json", desktop));
const { createServer } = await import(need.resolve("vite"));
const { chromium } = playwright();

/** Installed for all projects: `require` finds it there through NODE_PATH. */
function playwright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch {
    console.error('Playwright is missing: npm install --global playwright, npx playwright install chromium, then run this with NODE_PATH="$(npm root --global)"');
    process.exit(1);
  }
}

const wanted = args.filter((arg) => !arg.startsWith("--"));
const shots = SHOTS.filter((shot) => !wanted.length || wanted.includes(shot.name));
// Tailwind reads its configuration from the current folder.
process.chdir(fileURLToPath(desktop));
const server = await createServer({
  root: fileURLToPath(desktop),
  configFile: fileURLToPath(new URL("vite.config.ts", desktop)),
  mode: "demo",
  logLevel: "error",
  server: { port: 1431, strictPort: false },
});
await server.listen();
const browser = await chromium.launch();
mkdirSync(out, { recursive: true });
let failed = 0;

async function take(theme) {
  const context = await browser.newContext({
    viewport: { width: 1312, height: 860 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    locale: "en-US",
    timezoneId: "Europe/Rome",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
  });
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" }));
  for (const shot of shots) {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.setDefaultNavigationTimeout(60000);
    page.on("pageerror", (error) => {
      failed += 1;
      console.error(`${shot.name}: ${error.message}`);
    });
    await page.clock.setFixedTime(new Date("2026-11-27T10:03:20Z"));
    // Options that are not text (lists, objects) go to the made-up data as they are.
    if (shot.data) await page.addInitScript((data) => { globalThis.__SHOT = data; }, shot.data);
    const query = new URLSearchParams({ theme, ...shot.options });
    await page.goto(`${server.resolvedUrls.local[0]}?${query}#${shot.route}`);
    try {
      await page.waitForSelector("#app main", { timeout: 60000 });
      await page.waitForTimeout(1000);
      await shot.steps?.(page);
      await page.waitForTimeout(500);
      await page.screenshot({ path: fileURLToPath(new URL(`${shot.name}-${theme}.png`, out)) });
      console.log(`${shot.name}-${theme}`);
    } catch (error) {
      failed += 1;
      console.error(`${shot.name}-${theme}: ${error.message}`);
    }
    await page.close();
  }
  await context.close();
}

await Promise.all(["light", "dark"].map(take));
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
