#!/usr/bin/env node
// Prepares the infrastructure connectors for a release build: the package
// cipi/connectors of cipi/gui at a pinned tag, with its PHP dependencies, in
// apps/desktop/src-tauri/resources/connectors. The bundle configurations take
// the folder from there. Without it a development build works all the same: its
// Providers page says that the connectors are not part of it.
//
//   node scripts/connectors.mjs
//   npm run tauri build -- --config src-tauri/tauri.bundle-macos.conf.json \
//     --config src-tauri/tauri.connectors.conf.json
//
// scripts/connectors.lock holds the exact PHP packages, so that two builds of
// one version are the same; "--update" picks them anew, after a change of TAG.
//
// Needs git, PHP 8.3 or newer and composer. CIPI_GUI_DIR takes the package
// from a local clone of cipi/gui instead, as it is there, to work on both.

import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = "https://github.com/cipi-sh/gui.git";
const TAG = "5.2.0";
// A tag can be moved, a commit cannot. Change both together.
const COMMIT = "f293b60ebc401288f5becc509bb13de5ddbae72d";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "apps/desktop/src-tauri/resources/connectors");
const lock = join(root, "scripts/connectors.lock");
const update = process.argv.includes("--update");

const run = (command, args, cwd) =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

function need(command, args, what) {
  try {
    return run(command, args);
  } catch {
    console.error(`${command} is needed to prepare the connectors: ${what}`);
    process.exit(1);
  }
}

need("git", ["--version"], "install git.");
const php = need("php", ["-r", "echo PHP_VERSION_ID;"], "install PHP 8.3 or newer.");
if (Number(php) < 80300) {
  console.error("PHP 8.3 or newer is needed to prepare the connectors.");
  process.exit(1);
}
need("composer", ["--version", "--no-ansi"], "see https://getcomposer.org/download/.");

const work = mkdtempSync(join(tmpdir(), "cipi-connectors-"));
try {
  let gui = process.env.CIPI_GUI_DIR && resolve(process.env.CIPI_GUI_DIR);
  let from = "a local clone";
  if (!gui) {
    gui = join(work, "gui");
    from = `${TAG} (${COMMIT.slice(0, 7)})`;
    console.log(`Fetching cipi/gui ${TAG}`);
    mkdirSync(gui);
    run("git", ["init", "--quiet"], gui);
    run("git", ["fetch", "--quiet", "--depth", "1", REPOSITORY, `refs/tags/${TAG}`], gui);
    const commit = run("git", ["rev-parse", "FETCH_HEAD^{commit}"], gui);
    if (commit !== COMMIT) {
      throw new Error(`the tag ${TAG} of cipi/gui is at ${commit}, not at ${COMMIT}: it was moved`);
    }
    run("git", ["checkout", "--quiet", "FETCH_HEAD"], gui);
  }

  const source = join(gui, "packages/connectors");
  if (!existsSync(join(source, "src/Host/Host.php"))) {
    throw new Error(`there is no connectors package in ${gui}`);
  }
  const staged = join(work, "connectors");
  cpSync(source, staged, {
    recursive: true,
    filter: (path) => !["vendor", "tests", ".git"].includes(path.slice(source.length + 1).split("/")[0]),
  });

  // The oldest PHP the app runs them with decides what composer may pick.
  run("composer", ["config", "platform.php", "8.3.0"], staged);
  if (!update) {
    copyFileSync(lock, join(staged, "composer.lock"));
  }
  console.log("Installing its dependencies");
  run("composer", ["install", "--no-dev", "--no-interaction", "--no-progress", "--prefer-dist", "--classmap-authoritative"], staged);

  const answer = execFileSync("php", ["bin/cipi-connectors"], {
    cwd: staged,
    encoding: "utf8",
    input: '{"id":1,"method":"catalog"}\n',
  });
  const count = JSON.parse(answer).result?.length ?? 0;
  if (count === 0) {
    throw new Error("the package does not answer");
  }

  if (update) {
    copyFileSync(join(staged, "composer.lock"), lock);
  }

  const licences = JSON.parse(readFileSync(join(staged, "vendor/composer/installed.json"), "utf8")).packages;
  writeFileSync(
    join(staged, "THIRD-PARTY.txt"),
    licences.map((p) => `${p.name} ${p.version}: ${(p.license ?? []).join(", ")}`).join("\n") + "\n",
  );

  rmSync(out, { recursive: true, force: true });
  mkdirSync(dirname(out), { recursive: true });
  try {
    renameSync(staged, out);
  } catch {
    cpSync(staged, out, { recursive: true });
  }
  console.log(`${count} connectors from ${from} are in ${out}`);
} catch (error) {
  console.error(`The connectors were not prepared: ${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
