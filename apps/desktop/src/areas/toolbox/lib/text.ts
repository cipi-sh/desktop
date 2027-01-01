/** The words of a name, however it is written: `userID`, `user-id`, `User Id`. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
const lower = (text: string): string[] => wordsOf(text).map((w) => w.toLowerCase());

/** What `Str::slug()` of Laravel makes. */
export function slug(text: string): string {
  const special: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ł: "l", "@": "-at-" };
  return text
    .toLowerCase()
    .replace(/[ßæœøđł@]/g, (c) => special[c] ?? c)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/_+/g, "-")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s-]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const CASES: readonly { id: string; label: string; make: (text: string) => string }[] = [
  { id: "camel", label: "camelCase", make: (t) => lower(t).map((w, i) => (i ? capital(w) : w)).join("") },
  { id: "studly", label: "StudlyCase", make: (t) => lower(t).map(capital).join("") },
  { id: "snake", label: "snake_case", make: (t) => lower(t).join("_") },
  { id: "kebab", label: "kebab-case", make: (t) => lower(t).join("-") },
  { id: "constant", label: "CONSTANT_CASE", make: (t) => lower(t).join("_").toUpperCase() },
  { id: "title", label: "Title Case", make: (t) => lower(t).map(capital).join(" ") },
  { id: "slug", label: "slug", make: slug },
  { id: "lower", label: "lower case", make: (t) => t.toLowerCase() },
  { id: "upper", label: "UPPER CASE", make: (t) => t.toUpperCase() },
];

export interface Count {
  characters: number;
  words: number;
  lines: number;
  bytes: number;
}

export function countText(text: string): Count {
  return {
    characters: [...text].length,
    words: text.split(/\s+/).filter(Boolean).length,
    lines: text ? text.split("\n").length : 0,
    bytes: new TextEncoder().encode(text).length,
  };
}

const lines = (text: string): string[] => text.split(/\r?\n/);

export const LINES: readonly { id: string; label: string; hint: string; make: (text: string) => string }[] = [
  { id: "sort", label: "Sort", hint: "From A to Z, with 9 before 10", make: (t) => lines(t).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join("\n") },
  { id: "unique", label: "Remove repeated", hint: "Keeps the first of the lines that are the same", make: (t) => [...new Set(lines(t))].join("\n") },
  { id: "trim", label: "Trim", hint: "Takes the spaces off both ends", make: (t) => lines(t).map((l) => l.trim()).join("\n") },
  { id: "empty", label: "Remove empty", hint: "Takes out the lines with nothing in them", make: (t) => lines(t).filter((l) => l.trim()).join("\n") },
  { id: "reverse", label: "Reverse", hint: "The last line first", make: (t) => lines(t).reverse().join("\n") },
  { id: "join", label: "To a quoted list", hint: "'one', 'two', for PHP or SQL", make: (t) => lines(t).map((l) => l.trim()).filter(Boolean).map((l) => `'${l.replace(/'/g, "\\'")}'`).join(", ") },
];

export interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
  before: number | null;
  after: number | null;
}

/** The lines two texts have in common, and the ones they do not. */
export function compare(before: string, after: string): DiffLine[] {
  const [a, b] = [lines(before), lines(after)];
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let tail = 0;
  while (tail < a.length - top && tail < b.length - top && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const [x, y] = [a.slice(top, a.length - tail), b.slice(top, b.length - tail)];
  if (x.length * y.length > 9_000_000) throw new Error("The two texts differ in too many lines to be compared here.");

  const width = y.length + 1;
  const best = new Uint32Array((x.length + 1) * width);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) best[i * width + j] = x[i] === y[j] ? best[(i + 1) * width + j + 1]! + 1 : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);

  const out: DiffLine[] = a.slice(0, top).map((text, i) => ({ kind: "same", text, before: i + 1, after: i + 1 }));
  let [i, j] = [0, 0];
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) out.push({ kind: "same", text: x[i]!, before: top + ++i, after: top + ++j });
    else if (j >= y.length || (i < x.length && best[(i + 1) * width + j]! >= best[i * width + j + 1]!)) out.push({ kind: "removed", text: x[i]!, before: top + ++i, after: null });
    else out.push({ kind: "added", text: y[j]!, before: null, after: top + ++j });
  }
  for (let k = 0; k < tail; k++) out.push({ kind: "same", text: a[a.length - tail + k]!, before: a.length - tail + k + 1, after: b.length - tail + k + 1 });
  return out;
}
