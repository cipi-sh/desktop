/*
 * Packs the extension for the stores: `node apps/browser/pack.mjs [folder]`.
 *
 * In the repository there is one manifest for every browser, with a key that
 * gives the folder the same id everywhere. A store gives its own, and complains
 * about what is for another browser.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(here, "dist"));
const FILES = ["background.js", "content.js", "popup.css", "popup.html", "popup.js", "icons"];
const manifest = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8"));
const { key: _, ...shared } = manifest;
const { browser_specific_settings: __, ...chrome } = shared;
const { minimum_chrome_version: ___, ...firefox } = shared;
const PACKS = {
  chrome: { ...chrome, background: { service_worker: manifest.background.service_worker } },
  firefox: { ...firefox, background: { scripts: manifest.background.scripts } },
};

mkdirSync(out, { recursive: true });
for (const [name, its] of Object.entries(PACKS)) {
  const folder = mkdtempSync(join(tmpdir(), "cipi-passwords-"));
  for (const file of FILES) cpSync(join(here, file), join(folder, file), { recursive: true });
  cpSync(join(here, "../../LICENSE"), join(folder, "LICENSE"));
  writeFileSync(join(folder, "manifest.json"), JSON.stringify(its, null, 2) + "\n");
  const pack = join(out, `cipi-passwords-${manifest.version}-${name}.zip`);
  rmSync(pack, { force: true });
  execFileSync("zip", ["-qrX", pack, "."], { cwd: folder });
  rmSync(folder, { recursive: true });
  console.log(pack);
}
