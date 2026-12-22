/**
 * A little colour for code, a line at a time: comments, strings, numbers and
 * the common keywords. It knows no grammar on purpose. A diff shows pieces of
 * files, and a wrong guess about what is above them would colour everything.
 */
import type { Segment } from "./diff";

export type TokenKind = "comment" | "string" | "number" | "keyword" | "plain";

export interface Token {
  kind: TokenKind;
  text: string;
}

type Family = "c" | "hash" | "sql" | "markup" | "style";

const FAMILIES: Record<string, Family> = {
  ...Object.fromEntries(
    "php js mjs cjs ts tsx jsx vue svelte go rs java kt swift c h cpp cs dart scala json json5".split(" ").map((e) => [e, "c"]),
  ),
  ...Object.fromEntries(
    "py rb sh bash zsh fish yml yaml toml env conf ini dockerfile makefile gitignore editorconfig properties"
      .split(" ")
      .map((e) => [e, "hash"]),
  ),
  sql: "sql",
  html: "markup",
  xml: "markup",
  svg: "markup",
  css: "style",
  scss: "style",
  less: "style",
};

const KEYWORDS =
  "abstract as async await break case catch class const continue declare def default do echo elif else elseif end enum export extends extern false final finally fn for foreach from func function get if implements import in instanceof interface is let match mod mut namespace new nil None not null or and package pass private protected pub public readonly require return self set static struct super switch this throw trait true True False try type typeof undefined unset use var void while with yield";

const SQL =
  "select from where insert into values update delete create alter drop table index view join left right inner outer on group by order having limit offset as and or not null primary key foreign references default unique constraint add column if exists set begin commit";

const words = (list: string): string => list.split(" ").join("|");
const STRING = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|` + "`(?:\\\\.|[^`\\\\])*`";
const NUMBER = String.raw`(?<![\w$-])\d[\d_]*(?:\.\d+)?(?![\w-])`;

function pattern(comment: string, keyword: string, flags = ""): RegExp {
  return new RegExp(`(?<comment>${comment})|(?<string>${STRING})|(?<number>${NUMBER})|(?<keyword>${keyword})`, `g${flags}`);
}

const PATTERNS: Record<Family, RegExp> = {
  c: pattern(String.raw`(?<!:)\/\/.*$|\/\*.*?(?:\*\/|$)|^\s*\*(?:\s.*|\/)?$|^\s*#(?!\[).*$`, String.raw`(?<![\w$>.-])(?:${words(KEYWORDS)})(?![\w-])`),
  hash: pattern(String.raw`(?:^|(?<=\s))#.*$`, String.raw`(?<![\w$.-])(?:${words(KEYWORDS)})(?![\w-])|^\s*[\w.-]+(?=\s*[:=])`),
  sql: pattern(String.raw`--.*$`, String.raw`\b(?:${words(SQL)})\b`, "i"),
  markup: pattern(String.raw`<!--.*?(?:-->|$)`, String.raw`<\/?[\w:-]+|\/?>`),
  style: pattern(String.raw`\/\*.*?(?:\*\/|$)|^\s*\*.*$`, String.raw`@[\w-]+|[\w-]+(?=\s*:\s)`),
};

/** The family of a file by its name, or null for one that is not coloured. */
export function familyOf(path: string): Family | null {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (name.endsWith(".blade.php")) return "markup";
  if (name.startsWith(".env")) return "hash";
  return FAMILIES[name.slice(name.lastIndexOf(".") + 1)] ?? null;
}

export function highlight(text: string, family: Family | null): Token[] {
  if (!family || text.length > 1000) return text ? [{ kind: "plain", text }] : [];
  const tokens: Token[] = [];
  let at = 0;
  for (const found of text.matchAll(PATTERNS[family])) {
    if (!found[0]) continue;
    if (found.index > at) tokens.push({ kind: "plain", text: text.slice(at, found.index) });
    const kind = Object.entries(found.groups ?? {}).find(([, value]) => value !== undefined)?.[0] ?? "plain";
    tokens.push({ kind: kind as TokenKind, text: found[0] });
    at = found.index + found[0].length;
  }
  if (at < text.length) tokens.push({ kind: "plain", text: text.slice(at) });
  return tokens;
}

export interface Piece extends Token {
  changed: boolean;
}

/** Lays the marks of what changed over the coloured text. */
export function pieces(tokens: readonly Token[], marks: readonly Segment[] | undefined): Piece[] {
  if (!marks) return tokens.map((t) => ({ ...t, changed: false }));
  const out: Piece[] = [];
  let mark = 0;
  let used = 0;
  for (const token of tokens) {
    let rest = token.text;
    while (rest) {
      const segment = marks[mark];
      const room = segment ? segment.text.length - used : rest.length;
      const text = rest.slice(0, room);
      out.push({ kind: token.kind, text, changed: segment?.changed ?? false });
      rest = rest.slice(text.length);
      used += text.length;
      if (segment && used >= segment.text.length) {
        mark += 1;
        used = 0;
      }
    }
  }
  return out;
}
