import { FOLDER } from "../api";

/** Links between pages. Paths are from `.docs`, those of the code from the
 *  root of the project. */

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
function joined(folder: string, path: string): string | null {
  const out = folder ? folder.split("/") : [];
  for (const part of path.split("/")) {
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}
/** From one page to another, as it is written in the first. */
export function relative(from: string, to: string): string {
  const [a, b] = [folderOf(from).split("/").filter(Boolean), to.split("/")];
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => ".."), ...b.slice(same)].join("/");
}
export type Target = { page: string; anchor: string } | { code: string; line?: number } | { web: string };
/** What a link in `page` leads to. A file of the docs is a `page` too. */
export function resolve(page: string, href: string): Target | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith("//")) return { web: href };
  const [path = "", anchor = ""] = safely(href).split("#");
  if (!path) return { page, anchor };
  const at = path.startsWith("/") ? path.slice(1) : joined(joined(FOLDER, folderOf(page)) ?? FOLDER, path);
  if (at === null) return null;
  if (at.startsWith(`${FOLDER}/`) || at === FOLDER) return { page: at.slice(FOLDER.length + 1), anchor };
  const line = Number(/^L(\d+)/.exec(anchor)?.[1]) || undefined;
  return { code: at, ...(line ? { line } : {}) };
}
function safely(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}

/** Calls `edit` on the text outside of code, which is left as it is. */
export function outsideCode(text: string, edit: (part: string) => string): string {
  return text.split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\2(?!`))/m).map((part, i) => (part === undefined ? "" : i % 3 === 0 ? edit(part) : i % 3 === 1 ? part : "")).join("");
}
const LINK = /(\]\(\s*<?|^[ \t]*\[[^\]\n]+\]:[ \t]*<?|\bsrc=")([^)\s>"]+)/gm;
/** The links of a page, as they are written. */
export function linksIn(text: string): string[] {
  const out: string[] = [];
  outsideCode(text, (part) => {
    for (const [, , href] of part.matchAll(LINK)) out.push(href!);
    return part;
  });
  return out;
}
/** The text of a page that was at `was` and is at `now`, when other pages and
 *  files moved too. A link that was right is right again. */
export function rewritten(text: string, was: string, now: string, moved: ReadonlyMap<string, string>): string {
  return outsideCode(text, (part) => part.replace(LINK, (whole, before: string, href: string) => {
    const to = resolve(was, href);
    if (!to || "web" in to || href.startsWith("#") || href.startsWith("/")) return whole;
    const anchor = href.includes("#") ? href.slice(href.indexOf("#")) : "";
    const [from, target] = "page" in to ? [`${FOLDER}/${now}`, `${FOLDER}/${moved.get(to.page) ?? to.page}`] : [`${FOLDER}/${now}`, to.code];
    if (was === now && "page" in to && !moved.has(to.page)) return whole;
    if (was === now && "code" in to) return whole;
    return `${before}${encodeURI(relative(from, target))}${anchor}`;
  }));
}

/** Who leads to each page, and what leads nowhere. */
export function linkMap(pages: readonly { path: string; text: string | null }[]): { to: Map<string, string[]>; lost: Map<string, string[]> } {
  const [to, lost] = [new Map<string, string[]>(), new Map<string, string[]>()];
  const known = new Set(pages.map((p) => p.path));
  const push = (map: Map<string, string[]>, key: string, value: string): void => {
    const all = map.get(key) ?? [];
    if (!all.includes(value)) map.set(key, [...all, value]);
  };
  for (const { path, text } of pages) {
    for (const href of linksIn(text ?? "")) {
      const target = resolve(path, href);
      if (!target || !("page" in target)) continue;
      const page = pageAt(target.page, known);
      if (!page) push(lost, path, href);
      else if (page !== path) push(to, page, path);
    }
  }
  return { to, lost };
}
/** A link may leave out `README.md`, or the ending. */
export function pageAt(path: string, known: ReadonlySet<string>): string | null {
  const plain = path.replace(/\/+$/, "");
  return [plain, `${plain}.md`, plain ? `${plain}/README.md` : "README.md"].find((p) => known.has(p)) ?? null;
}
