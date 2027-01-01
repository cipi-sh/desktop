import type { Piece } from "@/areas/brief/api";
import { nameOf, titled } from "@/areas/brief/lib/files";

import { FILES } from "../api";

/** A page, with those under it. `how/mail.md` is under `how.md`, or under
 *  `how/README.md`, or under a folder nobody wrote a page for. */
export interface Leaf {
  /** Its address: `how/mail`. The home page has none. */
  id: string;
  /** Where its text is, from `.docs`. */
  file: string | null;
  title: string;
  text: string;
  changed: number;
  children: Leaf[];
}
const HIDDEN = /(^|\/)(AGENTS|CLAUDE)\.md$/;

/** What is above the text, between `---`: GitHub and we do not show it. */
export function front(text: string): { head: string; body: string } {
  const head = /^---\r?\n[\s\S]*?\r?\n---\r?\n\s*/.exec(text)?.[0] ?? "";
  return { head, body: text.slice(head.length) };
}
/** Says that the page is still right, whatever changed in the code. */
export function withCheck(text: string, day: string): string {
  const { head, body } = front(text);
  if (!head) return `---\nchecked: ${day}\n---\n\n${body}`;
  return (/^checked:.*$/m.test(head) ? head.replace(/^checked:.*$/m, `checked: ${day}`) : head.replace(/\n---/, `\nchecked: ${day}\n---`)) + body;
}
export const lastOf = (id: string): string => id.slice(id.lastIndexOf("/") + 1);
export const above = (id: string): string => id.slice(0, Math.max(0, id.lastIndexOf("/")));

export function pagesOf(pieces: readonly Piece[]): Piece[] {
  return pieces.filter((p) => p.text !== null && /\.md$/i.test(p.path) && !HIDDEN.test(p.path) && !p.path.startsWith(`${FILES}/`));
}

export function treeOf(pieces: readonly Piece[], orders: Readonly<Record<string, string[]>> = {}): { home: Leaf | null; tree: Leaf[]; byId: Map<string, Leaf> } {
  const byId = new Map<string, Leaf>();
  const leaf = (id: string): Leaf => {
    let found = byId.get(id);
    if (!found) {
      byId.set(id, (found = { id, file: null, title: nameOf(lastOf(id)), text: "", changed: 0, children: [] }));
      if (id && above(id)) leaf(above(id));
    }
    return found;
  };
  const pages = pagesOf(pieces);
  const known = new Set(pages.map((p) => p.path));
  for (const p of pages) {
    const plain = p.path.replace(/\.md$/i, "");
    const isReadme = /(^|\/)README$/i.test(plain);
    // Two pages for the same place: both are shown.
    const id = isReadme ? above(plain) : known.has(`${plain}/README.md`) ? p.path : plain;
    const { body } = front(p.text ?? "");
    Object.assign(leaf(id), { file: p.path, title: titled(body).title || (id ? nameOf(lastOf(id)) : "Home"), text: p.text ?? "", changed: p.changed });
  }
  const tree: Leaf[] = [];
  for (const l of byId.values()) if (l.id) (above(l.id) ? byId.get(above(l.id))!.children : tree).push(l);
  const sort = (folder: string, leaves: Leaf[]): void => {
    const order = orders[folder] ?? [];
    const at = (l: Leaf): number => (order.includes(lastOf(l.id)) ? order.indexOf(lastOf(l.id)) : order.length);
    leaves.sort((a, b) => at(a) - at(b) || a.title.localeCompare(b.title, undefined, { numeric: true }));
    for (const l of leaves) sort(l.id, l.children);
  };
  sort("", tree);
  return { home: byId.get("") ?? null, tree, byId };
}
/** Every page in the order they are read. */
export const flat = (leaves: readonly Leaf[], depth = 0): (Leaf & { depth: number })[] => leaves.flatMap((l) => [{ ...l, depth }, ...flat(l.children, depth + 1)]);

/** What goes where when a page moves, with all that is under it. */
export function moves(pieces: readonly Piece[], leaf: Leaf, to: string, name: string): { entries: [from: string, to: string][]; files: Map<string, string> } {
  const id = to ? `${to}/${name}` : name;
  const entries: [string, string][] = [];
  const files = new Map<string, string>();
  if (leaf.file && !/(^|\/)README\.md$/i.test(leaf.file)) {
    entries.push([leaf.file, `${id}.md`]);
    files.set(leaf.file, `${id}.md`);
  }
  const inside = pieces.filter((p) => p.path.startsWith(`${leaf.id}/`));
  if (inside.length) {
    entries.push([leaf.id, id]);
    for (const p of inside) files.set(p.path, id + p.path.slice(leaf.id.length));
  }
  return { entries, files };
}

/** The headings of a page, with the anchors GitHub gives them. */
export function headings(text: string): { level: number; title: string; anchor: string }[] {
  const out: { level: number; title: string; anchor: string }[] = [];
  const anchor = anchors();
  let fenced = false;
  for (const line of front(text).body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^(#{1,6})[ \t]+(.+?)[ \t#]*$/.exec(line);
    if (!match) continue;
    const title = match[2]!.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "");
    out.push({ level: match[1]!.length, title, anchor: anchor(title) });
  }
  return out;
}
export function anchors(): (title: string) => string {
  const seen = new Map<string, number>();
  return (title) => {
    const plain = title.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const n = seen.get(plain) ?? 0;
    seen.set(plain, n + 1);
    return n ? `${plain}-${n}` : plain;
  };
}
