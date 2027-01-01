import type { Piece } from "../api";

export const isLoose = (site: string): boolean => site.startsWith("brief:");

/** `Sconti per i clienti!` becomes `sconti-per-i-clienti`. */
export function slug(title: string, most = 48): string {
  const plain = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const words = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (words.length <= most) return words;
  const cut = words.slice(0, most + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf("-"), 20)).replace(/-+$/, "");
}

/** A name nobody has yet, with a number if it takes one. */
export function freeName(wanted: string, taken: Iterable<string>, ending = ""): string {
  const all = new Set([...taken].map((t) => t.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = `${wanted}${n === 1 ? "" : `-${n}`}${ending}`;
    if (!all.has(name.toLowerCase())) return name;
  }
}

export const today = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** The `# Title` of a text, and what follows it. */
export function titled(text: string): { title: string; body: string } {
  const match = /^\s*#[ \t]+(.+?)[ \t#]*(?:\r?\n|$)/.exec(text);
  return match ? { title: match[1]!.trim(), body: text.slice(match[0].length).replace(/^\s*\n/, "") } : { title: "", body: text };
}
export const withTitle = (title: string, body: string): string => `# ${title.trim() || "Untitled"}\n\n${body.replace(/^\s*\n/, "").trimEnd()}\n`;

export const fileOf = (path: string): string => path.split("/").pop() ?? path;
export const stem = (path: string): string => fileOf(path).replace(/\.[^.]+$/, "");
/** A file nobody gave a title: its name, without its date. */
export const nameOf = (path: string): string => stem(path).replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());

/** What a text says, in a line or two. */
export function gist(text: string, most = 160): string {
  const plain = titled(text).body
    .replace(/```[\s\S]*?```/g, " ").replace(/^#+\s+/gm, "").replace(/^\s*>\s?/gm, "")
    .replace(/\s*^\s*([-*]|\d+\.)\s+(\[[ x]\]\s+)?/gim, "\n\n")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "")
    // Where a line of its own ends without a stop, a dot keeps it from the next.
    .split(/\n\s*\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean)
    .reduce((all, part) => (!all ? part : /[.!?:;,…]$/.test(all) ? `${all} ${part}` : `${all} · ${part}`), "");
  return plain.length > most ? `${plain.slice(0, most).replace(/\s+\S*$/, "")}…` : plain;
}

export interface Row {
  path: string;
  title: string;
  changed: number;
  size: number;
  text: string;
}
const within = (pieces: readonly Piece[], folder: string): Piece[] => pieces.filter((p) => p.path.startsWith(`${folder}/`));
const row = (p: Piece): Row => ({ path: p.path, title: titled(p.text ?? "").title || nameOf(p.path), changed: p.changed, size: p.size, text: p.text ?? "" });

/** The newest first: names start with the day. */
export const notesOf = (pieces: readonly Piece[]): Row[] => within(pieces, "notes").filter((p) => p.text !== null).map(row).sort((a, b) => fileOf(b.path).localeCompare(fileOf(a.path)) || b.changed - a.changed);
/** A drawing is its `.md`, or the `.json` of the editor when that is missing. */
export function drawingsOf(pieces: readonly Piece[]): (Row & { picture: string | null })[] {
  const all = within(pieces, "drawings");
  const names = [...new Set(all.filter((p) => /\.(md|json)$/.test(p.path)).map((p) => stem(p.path)))].sort();
  return names.map((name) => {
    const of = (ending: string): Piece | undefined => all.find((p) => p.path === `drawings/${name}.${ending}`);
    const [text, source, picture] = [of("md"), of("json"), of("png")];
    return { ...row(text ?? source!), path: `drawings/${name}`, changed: Math.max(text?.changed ?? 0, source?.changed ?? 0), picture: picture ? picture.path : null };
  });
}
export const documentsOf = (pieces: readonly Piece[]): Row[] => within(pieces, "documents").map((p) => ({ ...row(p), title: fileOf(p.path) })).sort((a, b) => b.changed - a.changed);

const PICTURE = /\.(png|jpe?g|webp|gif|avif|svg|ico)$/i;
export const isPicture = (path: string): boolean => PICTURE.test(path);
export const isText = (path: string): boolean => /\.(md|txt|csv|tsv|json|ya?ml|xml|html?|log|sql)$/i.test(path);

export function sizeIn(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  return bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}
