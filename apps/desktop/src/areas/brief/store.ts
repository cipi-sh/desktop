import { reactive, ref, type Ref } from "vue";

import { makeFile, readFile, trashFile, writeFile } from "@/areas/site/api";
import type { IpcError } from "@/ipc/client";

import { briefInGit, FOLDER, keepBriefPrivate, looseBriefs, readBriefs, type Brief, type Kept, type Loose, type Piece } from "./api";
import { AGENT_FILES, FLOW_POINTER, FLOWS, GUIDE, isOldGuide, knowsBrief, pointTo } from "./lib/guide";

/** The briefs of every project, as they are on the disk. */
const briefs = reactive<Record<string, Brief | undefined>>({});
const loose = ref<Loose[]>([]);
/** Whether `loose` was asked for already. */
const known = ref(false);

const at = (path: string): string => `${FOLDER}/${path}`;
const signOf = (b: Brief): string => JSON.stringify([b.there, b.flow, b.pieces.map((p) => [p.path, p.size, p.changed])]);

async function look(sites: string[]): Promise<void> {
  const found = await readBriefs(sites);
  for (const site of sites) {
    const now = found.find((b) => b.site === site);
    const was = briefs[site];
    if (!now) delete briefs[site];
    else if (!was || signOf(was) !== signOf(now)) briefs[site] = now;
  }
}
async function lookLoose(): Promise<void> {
  loose.value = await looseBriefs();
  known.value = true;
}

/** Writes a file of the project, with the folder it is in if need be. */
async function write(site: string, path: string, text: string, stamp: string | null = null): Promise<string> {
  try {
    return await writeFile(site, path, text, stamp);
  } catch (e) {
    if ((e as IpcError).code !== "not_found" || stamp !== null) throw e;
    await makeFile(site, path.slice(0, path.lastIndexOf("/")), true).catch((again: IpcError) => {
      if (again.code !== "exists") throw again;
    });
    return writeFile(site, path, text, null);
  }
}
const textOf = (site: string, path: string): Promise<{ text: string; stamp: string } | null> =>
  readFile(site, path).catch((e: IpcError) => {
    if (e.code === "not_found") return null;
    throw e;
  });

async function put(site: string, path: string, text: string): Promise<void> {
  await write(site, at(path), text);
  await look([site]);
}
/** Changes a file as it is now, and again if something else just did. */
async function patch(site: string, path: string, edit: (now: string) => string): Promise<void> {
  for (let turn = 0; ; turn++) {
    const now = await textOf(site, at(path));
    const next = edit(now?.text ?? "");
    if (now && next === now.text) break;
    try {
      await write(site, at(path), next, now?.stamp ?? null);
      break;
    } catch (e) {
      if ((e as IpcError).code !== "changed" || turn >= 3) throw e;
    }
  }
  await look([site]);
}
async function trash(site: string, paths: string[]): Promise<void> {
  for (const path of paths) await trashFile(site, at(path));
  await look([site]);
}

export interface Start {
  title: string;
  /** Adds a pointer to the files every assistant reads. */
  tell: boolean;
  /** Stays out of Git. */
  priv: boolean;
}
/** Starts a brief, or brings back what is missing of one. */
async function begin(site: string, { title, tell, priv }: Start): Promise<void> {
  await write(site, at("README.md"), GUIDE);
  if (!(await textOf(site, at("BRIEF.md")))) await write(site, at("BRIEF.md"), `# ${title.trim() || "The brief"}\n`);
  if (priv && (await briefInGit(site)) === "shared") await keepBriefPrivate(site, true);
  if (tell) await tellAssistants(site, true);
  await look([site]);
  if (briefs[site]?.flow) await tellFlow(site);
}
async function tellAssistants(site: string, yes: boolean): Promise<void> {
  for (const file of AGENT_FILES) {
    const now = await textOf(site, file);
    // One that leads to the other says it already.
    if (yes && now && (knowsBrief(now.text) || /^@(\.\/)?AGENTS\.md\s*$/m.test(now.text))) continue;
    const next = pointTo(now?.text ?? "", yes);
    if (next === (now?.text ?? "")) continue;
    if (next) await write(site, file, next, now?.stamp ?? null);
    else await trashFile(site, file);
  }
}
const isTold = async (site: string): Promise<boolean> => (await Promise.all(AGENT_FILES.map((f) => textOf(site, f).catch(() => null)))).some((t) => t && knowsBrief(t.text));
async function tellFlow(site: string): Promise<void> {
  const flow = briefs[site]?.flow;
  if (!flow || flow.told) return;
  await write(site, `${FLOWS[flow.kind].folder}/client-materials/brief.md`, FLOW_POINTER);
  await look([site]);
}
/** An older guide of ours is replaced. */
async function freshen(site: string): Promise<void> {
  const brief = briefs[site];
  if (!brief?.there) return;
  const guide = brief.pieces.find((p) => p.path === "README.md");
  if (!guide || isOldGuide(guide.text)) await put(site, "README.md", GUIDE);
}

export function useBriefs(): {
  briefs: Record<string, Brief | undefined>;
  loose: Ref<Loose[]>;
  known: Ref<boolean>;
  look: typeof look;
  lookLoose: typeof lookLoose;
  piece: (site: string, path: string) => Piece | undefined;
  put: typeof put;
  patch: typeof patch;
  trash: typeof trash;
  begin: typeof begin;
  tellAssistants: typeof tellAssistants;
  isTold: typeof isTold;
  tellFlow: typeof tellFlow;
  freshen: typeof freshen;
} {
  return { briefs, loose, known, look, lookLoose, piece: (site, path) => briefs[site]?.pieces.find((p) => p.path === path), put, patch, trash, begin, tellAssistants, isTold, tellFlow, freshen };
}
export type { Kept };
