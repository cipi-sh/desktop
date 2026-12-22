#!/usr/bin/env node
// The notes of a release, from its section of CHANGELOG.md.
//
//   release-notes.mjs --version 3.0.0 --check
//       fails unless there is a "## [3.0.0]" section with something in it
//   release-notes.mjs --version 3.0.0 --out dist
//       writes dist/notes.md, the text of the GitHub release
//   … --archive dist/Cipi_….app.tar.gz --url https://…
//       and dist/latest.json, in Tauri's format, which Cipi 2 reads to learn
//       of the version (its archive must already be signed)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The body of the "## [version]" section of a changelog, or null. */
export function notesFor(changelog, version) {
  const lines = String(changelog).split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end).filter((l) => !/^\[[^\]]+\]:\s/.test(l));
  return body.join("\n").trim() || null;
}

/** latest.json, in the format of Tauri's updater. */
export function tauriManifest({ version, notes, signature, url, date = new Date() }) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a version: ${version}`);
  if (!signature?.trim()) throw new Error("The archive has no signature");
  if (!url?.startsWith("https://")) throw new Error(`The archive needs an https address: ${url}`);
  return {
    version,
    notes,
    pub_date: new Date(date).toISOString().replace(/\.\d{3}Z$/, "Z"),
    platforms: { "darwin-aarch64": { signature: signature.trim(), url } },
  };
}

function main(argv) {
  const value = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const version = value("--version");
  const notes = version && notesFor(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"), version);
  if (!notes) {
    console.error(`::error::CHANGELOG.md has no "## [${version}]" section: say what is new before releasing it.`);
    process.exit(1);
  }
  if (argv.includes("--check")) return;
  const out = value("--out") ?? ".";
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "notes.md"), `${notes}\n`);
  const archive = value("--archive");
  if (!archive) return;
  const signature = fs.readFileSync(`${archive}.sig`, "utf8");
  const latest = tauriManifest({ version, notes, signature, url: value("--url") });
  fs.writeFileSync(path.join(out, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2));
