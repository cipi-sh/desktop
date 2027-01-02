import { front, headings } from "./tree";

export interface Found {
  path: string;
  title: string;
  /** Around the first word, for who decides whether to open it. */
  excerpt: string;
  /** The heading it is under. */
  anchor: string;
}
const plain = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** The pages where every word is, those that are about it first. */
export function search<T extends { path: string; title: string; text: string }>(pages: readonly T[], words: string, limit = 30): (Found & { page: T })[] {
  const asked = plain(words).split(/\s+/).filter(Boolean);
  if (!asked.length) return [];
  const out: (Found & { page: T; points: number })[] = [];
  for (const page of pages) {
    // A drawing says its words in a language of its own.
    const body = front(page.text).body.replace(/^```mermaid\n[\s\S]*?^```/gm, (block) => block.replace(/[^\n]/g, " "));
    const [title, text] = [plain(page.title), plain(body)];
    if (!asked.every((w) => title.includes(w) || text.includes(w))) continue;
    const heads = headings(body);
    let points = 0;
    for (const w of asked) points += title.includes(w) ? 40 + (title.startsWith(w) ? 20 : 0) : heads.some((h) => plain(h.title).includes(w)) ? 15 : Math.min(8, text.split(w).length - 1);
    const at = Math.max(0, text.indexOf(asked.find((w) => text.includes(w) && !title.includes(w)) ?? asked[0]!));
    const before = body.slice(0, at).split("\n").filter((l) => /^#{2,6}\s/.test(l)).length;
    const under = heads.filter((h) => h.level > 1)[before - 1];
    const line = body.slice(body.lastIndexOf("\n", at - 1) + 1).split("\n").find((l) => l.trim() && !/^#\s/.test(l)) ?? "";
    out.push({ page, path: page.path, title: page.title, excerpt: line.replace(/^[#>\s*-]+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`|]/g, "").trim().slice(0, 200), anchor: under?.anchor ?? "", points });
  }
  return out.sort((a, b) => b.points - a.points || a.title.localeCompare(b.title)).slice(0, limit);
}
