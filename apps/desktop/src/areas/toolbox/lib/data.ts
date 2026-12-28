import { last } from "./words";

/** JSON to a PHP array and back. */
export type Data = null | boolean | number | string | Data[] | { [key: string]: Data };

/** Reads JSON, or a PHP array, whichever it is. The error says where. */
export function read(text: string): { data: Data; from: "json" | "php" } {
  const clean = text.trim();
  if (!clean) throw new Error("There is nothing to read.");
  let trouble: unknown;
  try {
    return { data: JSON.parse(clean) as Data, from: "json" };
  } catch (error) {
    trouble = error;
  }
  if (/^(<\?php|return\b|array\s*\(|\[)|=>/i.test(clean)) {
    try {
      return { data: new Php(clean).whole(), from: "php" };
    } catch (error) {
      if (/=>|^(<\?php|return\b|array\s*\()/i.test(clean)) throw error;
    }
  }
  throw new Error(jsonTrouble(clean, trouble));
}

function jsonTrouble(text: string, error: unknown): string {
  const said = error instanceof Error ? error.message : String(error);
  const at = /position (\d+)/.exec(said)?.[1];
  if (at === undefined) return `This is not JSON: ${said}`;
  const before = text.slice(0, Number(at)).split("\n");
  return `This is not JSON: look at line ${before.length}, column ${(last(before)?.length ?? 0) + 1}.`;
}

export const toJson = (data: Data, indent = 4): string => JSON.stringify(data, null, indent);

/** A PHP array with short brackets, as Pint writes it. */
export function toPhp(data: Data, depth = 0): string {
  const pad = "    ".repeat(depth + 1);
  const end = "    ".repeat(depth);
  if (data === null) return "null";
  if (typeof data === "string") return php(data);
  if (typeof data !== "object") return String(data);
  const rows = Array.isArray(data) ? data.map((v) => toPhp(v, depth + 1)) : Object.entries(data).map(([k, v]) => `${/^(0|-?[1-9]\d{0,17})$/.test(k) ? k : php(k)} => ${toPhp(v, depth + 1)}`);
  return rows.length ? `[\n${rows.map((r) => `${pad}${r},`).join("\n")}\n${end}]` : "[]";
}

const php = (text: string): string => (/[\n\r\t]/.test(text) ? `"${text.replace(/[\\"$]/g, "\\$&").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"` : `'${text.replace(/\\(?=\\|'|$)/g, "\\\\").replace(/'/g, "\\'")}'`);

/** Reads the literals of PHP: arrays, strings, numbers, true, false, null. It
 *  runs nothing: a call or a constant is refused. */
class Php {
  private at = 0;
  constructor(private readonly text: string) {}

  whole(): Data {
    this.skip();
    if (this.eat(/<\?php\b/iy)) this.skip();
    if (this.eat(/return\b/iy)) this.skip();
    if (this.eat(/\$\w+\s*=(?![=>])/y)) this.skip();
    const data = this.value();
    this.skip();
    this.eat(/;/y);
    this.skip();
    if (this.at < this.text.length) this.stop("something is left after the array");
    return data;
  }

  private eat(what: RegExp): string | null {
    what.lastIndex = this.at;
    const found = what.exec(this.text)?.[0] ?? null;
    if (found !== null) this.at += found.length;
    return found;
  }

  private skip(): void {
    this.eat(/(?:\s+|\/\/[^\n]*|#(?!\[)[^\n]*|\/\*[\s\S]*?\*\/)+/y);
  }

  private stop(why: string): never {
    const line = this.text.slice(0, this.at).split("\n").length;
    throw new Error(`This PHP cannot be read: ${why}, on line ${line}.`);
  }

  private value(): Data {
    this.skip();
    if (this.eat(/\[/y)) return this.list("]");
    if (this.eat(/array\s*\(/iy)) return this.list(")");
    const single = this.eat(/'(?:[^'\\]|\\[\s\S])*'/y);
    if (single) return single.slice(1, -1).replace(/\\([\\'])/g, "$1");
    const double = this.eat(/"(?:[^"\\]|\\[\s\S])*"/y);
    if (double) {
      if (/(^|[^\\])(\\\\)*\$[A-Za-z_{]/.test(double)) this.stop("a string has a variable inside");
      return double.slice(1, -1).replace(/\\(n|r|t|\$|"|\\)/g, (_, c: string) => ({ n: "\n", r: "\r", t: "\t" })[c] ?? c);
    }
    const number = this.eat(/[+-]?(?:\d[\d_]*)?\.?\d[\d_]*(?:e[+-]?\d+)?/iy);
    if (number) return Number(number.replace(/_/g, ""));
    const word = this.eat(/(?:true|false|null)\b/iy)?.toLowerCase();
    if (word) return word === "null" ? null : word === "true";
    return this.stop("only arrays, strings, numbers, true, false and null can be");
  }

  private list(end: "]" | ")"): Data {
    const rows: [string | number | null, Data][] = [];
    const close = end === "]" ? /\]/y : /\)/y;
    for (;;) {
      this.skip();
      if (this.eat(close)) break;
      if (rows.length && !this.eat(/,/y)) this.stop("a comma is missing");
      this.skip();
      if (rows.length && this.eat(close)) break;
      const first = this.value();
      this.skip();
      if (this.eat(/=>/y)) {
        if (first !== null && typeof first === "object") this.stop("an array cannot be a key");
        rows.push([typeof first === "number" ? first : first === null ? "" : typeof first === "boolean" ? Number(first) : first, this.value()]);
      } else rows.push([null, first]);
    }
    let next = 0;
    const keyed = rows.map(([key, value]): [string, Data] => {
      const whole = typeof key === "string" && /^(0|-?[1-9]\d*)$/.test(key) ? Number(key) : key;
      const name = whole ?? next;
      if (typeof name === "number") next = Math.max(next, Math.trunc(name) + 1);
      return [String(typeof name === "number" ? Math.trunc(name) : name), value];
    });
    const isList = keyed.every(([key], i) => key === String(i));
    return isList ? keyed.map(([, value]) => value) : Object.fromEntries(keyed);
  }
}
