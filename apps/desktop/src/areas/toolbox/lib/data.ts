/** JSON to a PHP array and back. */
export type Data = null | boolean | number | string | Literal | Data[] | { [key: string]: Data };

/** A number that JavaScript would write in another way, or round: `1.0`, an id
 *  of twenty digits. It goes out as it came in. */
export class Literal {
  constructor(readonly text: string) {}
}

/** JavaScript puts the keys that are whole numbers first. This is how they were. */
const ORDER = new WeakMap<object, string[]>();

function objectOf(rows: readonly (readonly [string, Data])[]): { [key: string]: Data } {
  const made = Object.fromEntries(rows);
  const keys = [...new Set(rows.map(([key]) => key))];
  if (keys.some((key, i) => Object.keys(made)[i] !== key)) ORDER.set(made, keys);
  return made;
}

const entriesOf = (data: { [key: string]: Data }): [string, Data][] => (ORDER.get(data) ?? Object.keys(data)).map((key) => [key, data[key]!]);

/** Reads JSON, or a PHP array, whichever it is. The error says where. */
export function read(text: string): { data: Data; from: "json" | "php" } {
  const clean = text.trim();
  if (!clean) throw new Error("There is nothing to read.");
  let trouble: unknown;
  try {
    return { data: readJson(clean), from: "json" };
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
  throw trouble;
}

/** Reads JSON. Each web view describes a mistake in its own way, and that of
 *  macOS does not say where it is: so it is read here. */
export const readJson = (text: string): Data => new Json(text).whole();

class Json {
  private at = 0;
  constructor(private readonly text: string) {}

  whole(): Data {
    const data = this.value();
    this.skip();
    if (this.at < this.text.length) this.stop("something is left after the end");
    return data;
  }

  private eat(what: RegExp): string | null {
    what.lastIndex = this.at;
    const found = what.exec(this.text)?.[0] ?? null;
    if (found !== null) this.at += found.length;
    return found;
  }

  private skip(): void {
    this.eat(/[ \t\r\n]+/y);
  }

  private stop(why: string, at = this.at): never {
    const before = this.text.slice(0, at).split("\n");
    throw new Error(`This is not JSON: ${why}, on line ${before.length}, column ${before[before.length - 1]!.length + 1}.`);
  }

  private value(): Data {
    this.skip();
    const next = this.text[this.at];
    if (next === "{") return this.object();
    if (next === "[") return this.array();
    if (next === '"') return this.string();
    const number = this.eat(/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.])/y);
    if (number !== null) return String(Number(number)) === number ? Number(number) : new Literal(number);
    const word = this.eat(/(?:true|false|null)\b/y);
    if (word) return word === "null" ? null : word === "true";
    if (next === undefined) this.stop("it ends too early");
    if (next === "'") this.stop("texts take double quotes");
    if (next === "," || next === "]" || next === "}") this.stop("a value is missing");
    return this.stop(/[\w$]/.test(next) ? `${this.eat(/[\w$.-]+/y)?.slice(0, 20)} is not a value: a text takes double quotes` : `${next} is not expected`);
  }

  private string(): string {
    const start = this.at;
    const found = this.eat(/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y);
    if (found !== null) return JSON.parse(found) as string;
    const good = this.eat(/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*/y) ?? "";
    if (this.text[start + good.length] === "\\") this.stop("a \\ inside a text takes another \\ before it");
    return this.stop("a text is not closed", start);
  }

  private array(): Data[] {
    const out: Data[] = [];
    this.items("]", () => out.push(this.value()));
    return out;
  }

  private object(): { [key: string]: Data } {
    const rows: [string, Data][] = [];
    this.items("}", () => {
      if (this.text[this.at] !== '"') this.stop("a name takes double quotes");
      const key = this.string();
      this.skip();
      if (!this.eat(/:/y)) this.stop("a : is missing after the name");
      rows.push([key, this.value()]);
    });
    return objectOf(rows);
  }

  private items(end: "]" | "}", one: () => void): void {
    this.at++;
    this.skip();
    if (this.text[this.at] === end) return void this.at++;
    for (;;) {
      one();
      this.skip();
      const next = this.text[this.at];
      if (next === end) return void this.at++;
      if (next === undefined) this.stop(`it ends before a ${end}`);
      if (next !== ",") this.stop("a comma is missing");
      const comma = this.at++;
      this.skip();
      if (this.text[this.at] === end) this.stop("there is a comma too many", comma);
    }
  }
}

export function toJson(data: Data, indent = 4, depth = 0): string {
  if (data instanceof Literal) return data.text;
  if (data === null || typeof data !== "object") return JSON.stringify(data);
  const [open, close] = Array.isArray(data) ? ["[", "]"] : ["{", "}"];
  const rows = Array.isArray(data)
    ? data.map((v) => toJson(v, indent, depth + 1))
    : entriesOf(data).map(([k, v]) => `${JSON.stringify(k)}:${indent ? " " : ""}${toJson(v, indent, depth + 1)}`);
  if (!rows.length) return open + close;
  if (!indent) return open + rows.join(",") + close;
  const pad = " ".repeat(indent * (depth + 1));
  return `${open}\n${rows.map((r) => pad + r).join(",\n")}\n${" ".repeat(indent * depth)}${close}`;
}

/** A PHP array with short brackets, as Pint writes it. */
export function toPhp(data: Data, depth = 0): string {
  const pad = "    ".repeat(depth + 1);
  const end = "    ".repeat(depth);
  if (data === null) return "null";
  if (data instanceof Literal) return data.text;
  if (typeof data === "string") return php(data);
  if (typeof data !== "object") return String(data);
  const rows = Array.isArray(data) ? data.map((v) => toPhp(v, depth + 1)) : entriesOf(data).map(([k, v]) => `${/^(0|-?[1-9]\d{0,17})$/.test(k) ? k : php(k)} => ${toPhp(v, depth + 1)}`);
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
    return isList ? keyed.map(([, value]) => value) : objectOf(keyed);
  }
}
