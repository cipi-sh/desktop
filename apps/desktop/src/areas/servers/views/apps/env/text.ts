/**
 * A `.env` as text and as variables. The text is what counts: a change of one
 * variable rewrites its line and leaves every other byte alone, the way the
 * server's own `cipi app env` does.
 */
export const MAX_BYTES = 65_536;
export const MAX_VARS = 500;
const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SECRET = /(PASSWORD|PASS|SECRET|TOKEN|_KEY$|^APP_KEY$|PRIVATE|CREDENTIAL|DSN)/i;

export const isSecret = (key: string): boolean => SECRET.test(key);
export const isKey = (key: string): boolean => KEY.test(key);

export interface Entry {
  key: string;
  value: string;
  /** Its first line, counted from 0, and how many it takes. */
  at: number;
  span: number;
  /** Spaces without quotes around them: Laravel refuses the whole file. */
  loose: boolean;
}
export interface Problem {
  /** Counted from 1, as an editor does. */
  line: number;
  text: string;
}
export interface Parsed {
  lines: string[];
  entries: Entry[];
  problems: Problem[];
}

const bare = (line: string): string => line.replace(/\r$/, "").trim();

/** Reads `rest` after the = sign: null when its quote does not close there. */
function read(rest: string): { value: string; tail: string; loose: boolean } | null {
  const quote = rest[0];
  if (quote === '"') {
    let value = "";
    for (let i = 1; i < rest.length; i++) {
      const next = rest[i + 1];
      if (rest[i] === "\\" && (next === '"' || next === "\\")) {
        value += next;
        i++;
      } else if (rest[i] === '"') return { value, tail: rest.slice(i + 1).trim(), loose: false };
      else value += rest[i];
    }
    return null;
  }
  if (quote === "'") {
    const end = rest.indexOf("'", 1);
    return end === -1 ? null : { value: rest.slice(1, end), tail: rest.slice(end + 1).trim(), loose: false };
  }
  // Without quotes it ends where a comment starts: a space, then #.
  const value = rest.replace(/[ \t]+#.*$/, "").trimEnd();
  return { value, tail: "", loose: /\s/.test(value) };
}

export function parse(text: string): Parsed {
  const lines = text.split("\n");
  const entries: Entry[] = [];
  const problems: Problem[] = [];
  for (let at = 0; at < lines.length; at++) {
    const line = bare((lines[at] ?? "").replace(/^\uFEFF/, "")).replace(/^export\s+/, "");
    // The fence of a code block, copied along with what is in it.
    if (line === "" || line.startsWith("#") || line.startsWith("```")) continue;
    const eq = line.indexOf("=");
    const key = line.slice(0, eq).trim();
    if (eq === -1) problems.push({ line: at + 1, text: "has no = sign, so it is not a variable." });
    else if (!KEY.test(key)) problems.push({ line: at + 1, text: `${key.slice(0, 40) || "An empty name"} is not a name. Letters, digits and _ only, not starting with a digit.` });
    else {
      const start = line.slice(eq + 1).trimStart();
      let found = read(start);
      let span = 1;
      // A key or a certificate runs over several lines, up to its closing quote.
      if (!found && (start[0] === '"' || start[0] === "'")) {
        let all = start;
        for (let next = at + 1; next < lines.length && !found; next++) {
          all += `\n${(lines[next] ?? "").replace(/\r$/, "")}`;
          found = read(all);
          span = next - at + 1;
        }
      }
      if (!found) problems.push({ line: at + 1, text: `${key} has a quote that never closes.` });
      else if (found.tail && !found.tail.startsWith("#")) problems.push({ line: at + 1, text: `${key} has text after its closing quote.` });
      else entries.push({ key, value: found.value, at, span, loose: found.loose });
      if (found) at += span - 1;
    }
  }
  return { lines, entries, problems };
}

/** As the server writes it: quoted when anything in it could be misread. */
export function quote(value: string): string {
  return /[\s#"'\\$`=]/.test(value) ? `"${value.replace(/["\\]/g, "\\$&")}"` : value;
}

const lineOf = (key: string, value: string, like = ""): string => `${key}=${quote(value)}${like.endsWith("\r") ? "\r" : ""}`;
const splice = (lines: readonly string[], at: number, span: number, ...put: string[]): string => [...lines.slice(0, at), ...put, ...lines.slice(at + span)].join("\n");

/** Gives the `index`th entry another value. Back to what it was in `base`, it
 *  gets the very line it had there. */
export function setValue(text: string, index: number, value: string, base = ""): string {
  const { lines, entries } = parse(text);
  const entry = entries[index];
  if (!entry) return text;
  const was = parse(base);
  const old = was.entries.filter((other) => other.key === entry.key && other.value === value).pop();
  const put = old ? was.lines.slice(old.at, old.at + old.span) : [lineOf(entry.key, value, lines[entry.at])];
  return splice(lines, entry.at, entry.span, ...put);
}

export function append(text: string, key: string, value: string): string {
  const end = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  return `${end}${lineOf(key, value, text.includes("\r\n") ? "\r" : "")}\n`;
}

export function removeAt(text: string, index: number): string {
  const { lines, entries } = parse(text);
  const entry = entries[index];
  return entry ? splice(lines, entry.at, entry.span) : text;
}

/** Gives a variable to a file: in its place when it is there, else last. */
export function put(text: string, key: string, value: string): string {
  const index = parse(text).entries.map((entry) => entry.key).lastIndexOf(key);
  return index === -1 ? append(text, key, value) : setValue(text, index, value);
}

/** Moves an entry, with the comment right above it, to the place of another. */
export function move(text: string, from: number, to: number): string {
  const { lines, entries } = parse(text);
  const entry = entries[from];
  const target = entries[to];
  if (!entry || !target || from === to) return text;
  const top = ({ at }: Entry): number => {
    let first = at;
    while (first > 0 && (lines[first - 1] ?? "").trimStart().startsWith("#")) first--;
    return first;
  };
  // Without a last newline the last line would grow into the next.
  const last = lines[lines.length - 1] === "" ? lines : [...lines, ""];
  const start = top(entry);
  const end = entry.at + entry.span;
  const block = last.slice(start, end);
  const place = to < from ? top(target) : target.at + target.span;
  const rest = [...last.slice(0, start), ...last.slice(end)];
  const at = place > start ? place - block.length : place;
  return [...rest.slice(0, at), ...block, ...rest.slice(at)].join("\n");
}

/** The names that are there more than once. The last one counts. */
export function duplicates(entries: readonly Entry[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { key } of entries) (seen.has(key) ? twice : seen).add(key);
  return [...twice];
}

export function dropDuplicates(text: string): string {
  let out = text;
  for (const key of duplicates(parse(text).entries)) {
    for (let { entries } = parse(out); entries.filter((entry) => entry.key === key).length > 1; { entries } = parse(out)) {
      out = removeAt(out, entries.findIndex((entry) => entry.key === key));
    }
  }
  return out;
}

export function quoteLoose(text: string): string {
  const { lines, entries } = parse(text);
  for (const entry of entries) if (entry.loose) lines[entry.at] = lineOf(entry.key, entry.value, lines[entry.at]);
  return lines.join("\n");
}

const values = (entries: readonly Entry[]): Map<string, string> => new Map(entries.map(({ key, value }) => [key, value]));

export interface Change {
  key: string;
  kind: "added" | "changed" | "removed";
  from: string | null;
  to: string | null;
}
export interface Changes {
  list: Change[];
  order: boolean;
  /** Something else than variables: comments, blank lines, quotes. */
  rest: boolean;
}

/** What saving `now` in place of `base` changes. */
export function changesOf(base: string, now: string): Changes {
  if (base === now) return { list: [], order: false, rest: false };
  const [old, next] = [parse(base), parse(now)];
  const [before, after] = [values(old.entries), values(next.entries)];
  const list: Change[] = [];
  for (const [key, to] of after) {
    const from = before.get(key);
    if (from === undefined) list.push({ key, kind: "added", from: null, to });
    else if (from !== to) list.push({ key, kind: "changed", from, to });
  }
  for (const [key, from] of before) if (!after.has(key)) list.push({ key, kind: "removed", from, to: null });
  const kept = (map: Map<string, string>, other: Map<string, string>): string => [...map.keys()].filter((key) => other.has(key)).join();
  const order = kept(before, after) !== kept(after, before);
  const others = ({ lines, entries }: Parsed): string => {
    const own = new Set(entries.flatMap(({ at, span }) => Array.from({ length: span }, (_, i) => at + i)));
    return lines.filter((_, i) => !own.has(i)).join("\n").trimEnd();
  };
  const twice = duplicates(old.entries).join() !== duplicates(next.entries).join();
  return { list, order, rest: twice || (others(old) !== others(next) && !order) || (list.length === 0 && !order) };
}

export const countOf = (changes: Changes): number => changes.list.length + (changes.order ? 1 : 0) + (changes.rest ? 1 : 0);

/** The same changes on another file: the one the server has by now. */
export function replay(text: string, changes: readonly Change[]): string {
  let out = text;
  for (const { key, kind, to } of changes) {
    if (kind !== "removed") out = put(out, key, to ?? "");
    else for (let index = parse(out).entries.findIndex((entry) => entry.key === key); index !== -1; index = parse(out).entries.findIndex((entry) => entry.key === key)) out = removeAt(out, index);
  }
  return out;
}

export const dump = (vars: Record<string, unknown>): string => Object.entries(vars).map(([key, value]) => `${lineOf(key, value === null || value === undefined ? "" : String(value))}\n`).join("");
export const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
