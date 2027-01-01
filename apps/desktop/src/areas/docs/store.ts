import { shallowReactive } from "vue";

import type { Piece } from "@/areas/brief/api";
import { freeName, slug, withTitle } from "@/areas/brief/lib/files";
import { FLOWS } from "@/areas/brief/lib/guide";
import { tell, textOf, told, write } from "@/areas/brief/write";
import { makeFile, renameFile, trashFile } from "@/areas/site/api";
import type { IpcError } from "@/ipc/client";

import { besideDocs, commitDocs, docsInGit, FOLDER, readDocs, type Docs, type InGit } from "./api";
import { DOCS_POINTER, flowPointer, GUIDE, isOldGuide } from "./lib/guide";
import { rewritten } from "./lib/links";
import { above, lastOf, moves, pagesOf, treeOf, type Leaf } from "./lib/tree";

/** The docs of every project, as they are on the disk. */
const docs = shallowReactive<Record<string, Docs | undefined>>({});
/** What Git knows of them. Null where there is no Git. */
const git = shallowReactive<Record<string, InGit | null | undefined>>({});
/** What the project says of itself elsewhere. */
const beside = shallowReactive<Record<string, Piece[] | undefined>>({});

const at = (path: string): string => `${FOLDER}/${path}`;
const signOf = (d: Docs): string => JSON.stringify([d.there, d.flow, d.flow_told, d.orders, d.pages.map((p) => [p.path, p.size, p.changed])]);

async function look(sites: string[]): Promise<void> {
  const found = await readDocs(sites);
  for (const site of sites) {
    const [now, was] = [found.find((d) => d.site === site), docs[site]];
    if (!now) delete docs[site];
    else if (!was || signOf(was) !== signOf(now)) docs[site] = now;
  }
}
async function lookGit(sites: string[]): Promise<void> {
  const found = await docsInGit(sites);
  for (const site of sites) {
    const now = found[site] ?? null;
    if (JSON.stringify(git[site]) !== JSON.stringify(now)) git[site] = now;
  }
}
async function lookBeside(site: string): Promise<void> {
  const now = await besideDocs(site);
  if (JSON.stringify(beside[site]?.map((p) => [p.path, p.changed])) !== JSON.stringify(now.map((p) => [p.path, p.changed]))) beside[site] = now;
}
/** After something changed in the files. */
async function after(site: string): Promise<void> {
  await look([site]);
  void lookGit([site]).catch(() => {});
}

// ── pages ──
const children = (site: string, parent: string): Leaf[] => {
  const { tree, byId } = treeOf(docs[site]?.pages ?? [], docs[site]?.orders);
  return parent ? (byId.get(parent)?.children ?? []) : tree;
};
async function order(site: string, parent: string, names: string[]): Promise<void> {
  await write(site, at(parent ? `${parent}/.order` : ".order"), `${names.join("\n")}\n`, null);
}
/** Keeps the order of a folder when it has one. */
async function reorder(site: string, parent: string, edit: (names: string[]) => string[]): Promise<void> {
  const names = docs[site]?.orders[parent];
  if (names) await order(site, parent, edit(names));
}

export interface NewPage {
  parent: string;
  title: string;
  body: string;
}
/** Returns the address of the new page. */
async function create(site: string, { parent, title, body }: NewPage): Promise<string> {
  await look([site]);
  const name = freeName(slug(title) || "page", children(site, parent).map((l) => lastOf(l.id)).concat("readme", "agents", "claude"));
  const id = parent ? `${parent}/${name}` : name;
  await write(site, at(`${id}.md`), withTitle(title, body));
  await reorder(site, parent, (names) => [...names, name]);
  await after(site);
  return id;
}
/** Moves a page with what is under it, and corrects the links. `before` is the
 *  page it goes before; without one it goes last, and with `undefined` where
 *  its title puts it. */
async function move(site: string, leaf: Leaf, to: string, wanted = lastOf(leaf.id), before?: string | null): Promise<string> {
  await look([site]);
  const from = above(leaf.id);
  const others = children(site, to).filter((l) => l.id !== leaf.id).map((l) => lastOf(l.id));
  const name = from === to && wanted === lastOf(leaf.id) ? wanted : freeName(wanted, [...others, "readme", "agents", "claude"]);
  const id = to ? `${to}/${name}` : name;
  if (id !== leaf.id) {
    const { entries, files } = moves(docs[site]?.pages ?? [], leaf, to, name);
    if (to) {
      await makeFile(site, at(to), true).catch((e: IpcError) => {
        if (e.code !== "exists") throw e;
      });
    }
    for (const [a, b] of entries) await renameFile(site, at(a), at(b));
    for (const page of pagesOf(docs[site]?.pages ?? [])) {
      const now = files.get(page.path) ?? page.path;
      const text = rewritten(page.text ?? "", page.path, now, files);
      if (text !== page.text) await write(site, at(now), text);
    }
  }
  if (from !== to) await reorder(site, from, (names) => names.filter((n) => n !== lastOf(leaf.id)));
  if (before !== undefined) {
    const place = before === null ? others.length : Math.max(0, others.indexOf(before));
    await order(site, to, [...others.slice(0, place), name, ...others.slice(place)]);
  } else await reorder(site, to, (names) => (names.includes(lastOf(leaf.id)) && from === to ? names.map((n) => (n === lastOf(leaf.id) ? name : n)) : [...names.filter((n) => n !== name), name]));
  await after(site);
  return id;
}
/** To the bin, with what is under it. */
async function trash(site: string, leaf: Leaf): Promise<void> {
  if (leaf.file) await trashFile(site, at(leaf.file));
  if (leaf.children.length && leaf.id) {
    await trashFile(site, at(leaf.id)).catch((e: IpcError) => {
      if (e.code !== "not_found") throw e;
    });
  }
  await reorder(site, above(leaf.id), (names) => names.filter((n) => n !== lastOf(leaf.id)));
  await after(site);
}

// ── the docs as a whole ──
export interface Start {
  title: string;
  body: string;
  /** Adds a pointer to the files every assistant reads. */
  say: boolean;
}
async function begin(site: string, { title, body, say }: Start): Promise<void> {
  await write(site, at("AGENTS.md"), GUIDE);
  if (!(await textOf(site, at("README.md")))) await write(site, at("README.md"), withTitle(title, body));
  if (say) await tell(site, DOCS_POINTER, true);
  await look([site]);
  if (docs[site]?.flow) await tellFlow(site);
  await after(site);
}
async function tellFlow(site: string): Promise<void> {
  const now = docs[site];
  if (!now?.flow || now.flow_told) return;
  await write(site, `${FLOWS[now.flow].folder}/client-materials/docs.md`, flowPointer(now.flow));
  await look([site]);
}
/** An older guide of ours is replaced. */
async function freshen(site: string): Promise<void> {
  const now = docs[site];
  if (!now?.there || !now.pages.length) return;
  const guide = now.pages.find((p) => p.path === "AGENTS.md");
  if (!guide || isOldGuide(guide.text)) await write(site, at("AGENTS.md"), GUIDE);
}
/** Lets Git see the docs when `.gitignore` leaves out what starts with a dot. */
async function letIn(site: string): Promise<void> {
  const now = await textOf(site, ".gitignore");
  await write(site, ".gitignore", `${(now?.text ?? "").trimEnd()}\n\n# The docs are for everybody\n!/.docs/\n!/.docs/.order\n!/.docs/**/.order\n`.trimStart(), now?.stamp ?? null);
  await after(site);
}
async function commit(site: string, message: string, paths: string[]): Promise<void> {
  await commitDocs(site, message, paths);
  await lookGit([site]);
}

export const useDocsStore = () => ({
  docs, git, beside, look, lookGit, lookBeside, after, order, create, move, trash, begin, tellFlow, freshen, letIn, commit,
  tellAssistants: (site: string, yes: boolean) => tell(site, DOCS_POINTER, yes),
  isTold: (site: string) => told(site, DOCS_POINTER),
});
