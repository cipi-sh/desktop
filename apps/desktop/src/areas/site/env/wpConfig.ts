/** The `define()`s of a `wp-config.php`, changed in place: the rest of the file
 *  is PHP and stays as it is. */
export interface Constant {
  key: string;
  /** As PHP writes it: `'name'`, `true`, `getenv('X')`. */
  raw: string;
  /** What it holds, when it is a plain value. */
  value: string;
  kind: "text" | "switch" | "number" | "code";
  from: number;
  to: number;
}

const DEFINE = /^[ \t]*define\s*\(\s*(['"])([A-Za-z_][A-Za-z0-9_]*)\1\s*,\s*((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\$]|\\.)*"|[^;'"]|'(?:[^'\\]|\\.)*')+?)\s*\)\s*;/gm;

function read(raw: string): Pick<Constant, "value" | "kind"> {
  const text = /^'((?:[^'\\]|\\.)*)'$/s.exec(raw) ?? /^"((?:[^"\\$]|\\.)*)"$/s.exec(raw);
  if (text) return { kind: "text", value: (text[1] ?? "").replace(/\\(['"\\])/g, "$1") };
  if (/^(true|false)$/i.test(raw)) return { kind: "switch", value: raw.toLowerCase() };
  if (/^-?\d+$/.test(raw)) return { kind: "number", value: raw };
  return { kind: "code", value: raw };
}

export function constants(text: string): Constant[] {
  const found: Constant[] = [];
  for (const match of text.matchAll(DEFINE)) {
    const raw = (match[3] ?? "").trim();
    found.push({ key: match[2] ?? "", raw, ...read(raw), from: match.index, to: match.index + match[0].length });
  }
  return found;
}

export const phpText = (value: string): string => `'${value.replace(/[\\']/g, "\\$&")}'`;

/** Gives a constant a value, written as PHP. A new one goes where WordPress
 *  says: above its "stop editing" line. */
export function define(text: string, key: string, raw: string): string {
  const line = `define( '${key}', ${raw} );`;
  const there = constants(text).find((c) => c.key === key);
  if (there) {
    const space = /^[ \t]*/.exec(text.slice(there.from))?.[0] ?? "";
    return text.slice(0, there.from) + space + line + text.slice(there.to);
  }
  const stop = /^[ \t]*(\/\*[^\n]*stop editing[^\n]*\*\/|(?:\/\*\* [^\n]*\n)?[ \t]*if\s*\(\s*!\s*defined\(\s*'ABSPATH'|require_once[^\n]*wp-settings\.php)/im.exec(text);
  const at = stop ? stop.index : text.length;
  return `${text.slice(0, at)}${line}\n\n${text.slice(at)}`;
}

export const tablePrefix = (text: string): string => /^\s*\$table_prefix\s*=\s*['"]([^'"]*)['"]/m.exec(text)?.[1] ?? "wp_";

const SALTS = ["AUTH_KEY", "SECURE_AUTH_KEY", "LOGGED_IN_KEY", "NONCE_KEY", "AUTH_SALT", "SECURE_AUTH_SALT", "LOGGED_IN_SALT", "NONCE_SALT"];
/** Gives a new `wp-config.php` keys of its own. */
export function withSalts(text: string, random: () => string = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(48))))): string {
  return SALTS.reduce((now, key) => define(now, key, phpText(random())), text);
}
