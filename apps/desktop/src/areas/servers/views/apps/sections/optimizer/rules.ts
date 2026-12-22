/** The file of the Optimizer: rules inside rules, redirects, languages and performance. */
export interface Rule {
  id?: string;
  note?: string;
  match?: string | string[];
  not?: string | string[];
  enabled?: boolean;
  set?: Record<string, Value>;
  canonical?: string;
  head?: string;
  headers?: Record<string, Value>;
  replace?: Replace | Replace[];
  select?: string;
  rules?: Rule[];
  [key: string]: unknown;
}
export type Value = string | number | boolean | null;
export interface Replace {
  text: string;
  with?: string;
  /** false: upper and lower case are the same. */
  case?: boolean;
}
export interface Redirect {
  from: string;
  to: string;
  status?: number;
}
export interface Translations {
  source?: string;
  languages?: string[];
  alternates?: boolean;
  collect?: boolean;
  skip?: string[];
  [key: string]: unknown;
}
export interface Performance {
  lazy_images?: boolean;
  eager_images?: number;
  defer_scripts?: boolean;
  defer_keep?: string[];
  preconnect?: boolean;
  images?: string[];
  critical_css?: string;
  [key: string]: unknown;
}
export interface Source {
  enabled?: boolean;
  rules?: Rule[];
  redirects?: Redirect[];
  translations?: Translations;
  performance?: Performance;
  [key: string]: unknown;
}
export interface Optimizer {
  enabled?: boolean;
  has_file?: boolean;
  engine?: boolean;
  source?: Source | null;
  version?: number | null;
  applied_at?: string | null;
  summary?: { translations?: Record<string, number> } | null;
}

/** Where a rule is: the place in the list, in the list inside that rule, and so on. */
export type Place = readonly number[];
export const DEEPEST = 5;

export const listOf = <T>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
export const globsOf = (paths: readonly string[]): string | string[] | undefined => (paths.length === 0 ? undefined : paths.length === 1 ? paths[0] : [...paths]);
export const ruleAt = (rules: readonly Rule[] | undefined, place: Place): Rule | null => {
  const [first, ...rest] = place;
  const rule = rules?.[first] ?? null;
  return rule && rest.length ? ruleAt(rule.rules, rest) : rule;
};
/** The list a rule is in, to be changed in place; one is made inside a rule that has none. */
export function siblings(source: Source, place: Place): Rule[] {
  let list = (source.rules ??= []);
  for (const index of place.slice(0, -1)) list = list[index].rules ??= [];
  return list;
}
export const samePlace = (a: Place | null, b: Place | null): boolean => !!a && !!b && a.join() === b.join();

export const countRules = (rules: readonly Rule[] | undefined): number => (rules ?? []).reduce((n, rule) => n + 1 + countRules(rule.rules), 0);
export const idsOf = (rules: readonly Rule[] | undefined): string[] => (rules ?? []).flatMap((rule) => [...(rule.id ? [rule.id] : []), ...idsOf(rule.rules)]);

/** What can be done to an element, and how it is written. */
export const ELEMENT: { key: string; label: string; as: "pairs" | "line" | "code" | "none" }[] = [
  { key: "attr", label: "Set attributes", as: "pairs" },
  { key: "text", label: "Replace its text", as: "line" },
  { key: "html", label: "Replace its content", as: "code" },
  { key: "before", label: "HTML before it", as: "code" },
  { key: "after", label: "HTML after it", as: "code" },
  { key: "prepend", label: "HTML at its start", as: "code" },
  { key: "append", label: "HTML at its end", as: "code" },
  { key: "add_class", label: "Add classes", as: "line" },
  { key: "remove_class", label: "Remove classes", as: "line" },
  { key: "remove", label: "Remove it from the page", as: "none" },
];
export const PARTS = [
  { key: "set", label: "Title and tags of the head", start: () => ({ title: "" }) },
  { key: "canonical", label: "Canonical address", start: () => "no-query" },
  { key: "select", label: "An element of the page", start: () => "" },
  { key: "replace", label: "Text replaced", start: () => [{ text: "", with: "" }] },
  { key: "headers", label: "Response headers", start: () => ({ "Cache-Control": "" }) },
  { key: "head", label: "HTML in the head", start: () => "" },
] as const;
export type Part = (typeof PARTS)[number]["key"];
export const HEAD_TAGS = ["title", "meta.description", "meta.robots", "html.lang", "og:title", "og:description", "og:image", "og:site_name", "twitter:card", "header.X-Frame-Options", "header.Referrer-Policy"];

/** What a rule does, in a few words each. */
export function does(rule: Rule): string[] {
  const some = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
  const tags = Object.keys(rule.set ?? {}).filter(Boolean);
  const headers = Object.keys(rule.headers ?? {}).filter(Boolean);
  const replaced = listOf(rule.replace).filter((r) => r.text).length;
  return [
    tags.length > 2 ? some(tags.length, "tag") : tags.join(", "),
    rule.canonical ? "canonical" : "",
    headers.length ? some(headers.length, "header") : "",
    rule.head ? "HTML in the head" : "",
    replaced ? some(replaced, "text") + " replaced" : "",
    rule.select ? `${rule.select}: ${ELEMENT.filter((op) => op.key in rule).map((op) => op.key.replace("_", " ")).join(", ") || "nothing yet"}` : "",
  ].filter(Boolean);
}

const isEmpty = (value: unknown): boolean => value === undefined || value === "" || (Array.isArray(value) && !value.length);

/** A rule as the file has it: nothing empty is written, and nothing that says what is so anyway. */
export function cleanRule(rule: Rule): Rule {
  const out: Rule = {};
  for (const [key, value] of Object.entries(rule)) {
    if (key === "rules") {
      const inside = (value as Rule[] | undefined)?.map(cleanRule) ?? [];
      if (inside.length) out.rules = inside;
    } else if (key === "replace") {
      const kept = listOf(value as Rule["replace"]).filter((r) => r.text);
      if (kept.length) out.replace = Array.isArray(value) ? kept : kept[0];
    } else if (key === "enabled") {
      if (value === false) out.enabled = false;
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      const kept = Object.entries(value).filter(([name]) => name !== "");
      if (kept.length) out[key] = Object.fromEntries(kept);
    } else if (!isEmpty(value) && !(key === "remove" && value !== true)) {
      out[key] = value;
    }
  }
  return out;
}

export function cleanSource(source: Source): Source {
  const out: Source = { ...source };
  if (source.rules) out.rules = source.rules.map(cleanRule);
  if (source.redirects) out.redirects = source.redirects.map(({ from, to, status }) => ({ from, to, ...(status && status !== 301 ? { status } : {}) }));
  if (source.performance) {
    const kept = Object.entries(source.performance).filter(([, value]) => value !== false && !isEmpty(value));
    if (kept.length) out.performance = Object.fromEntries(kept);
    else delete out.performance;
  }
  if (source.translations) out.translations = Object.fromEntries(Object.entries(source.translations).filter(([key, value]) => value !== undefined && !(key === "skip" && isEmpty(value))));
  else delete out.translations;
  return out;
}

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const idProblem = (id: string | undefined, all: readonly string[]): string | null =>
  !id ? null : !ID.test(id) ? "Lower-case letters, digits, - and _, 64 at most." : all.filter((other) => other === id).length > 1 ? `Another rule is called ${id}.` : null;
export const globProblem = (path: string): string | null => (/^\/[^\s"]*$/.test(path) ? null : "A path starts with /. A * stands for anything, as in /products/*.");
export const languageProblem = (code: string): string | null => (/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(code) ? null : "A language is written like en, de or pt-br.");

export function redirectProblem(redirect: Redirect, all: readonly Redirect[]): string | null {
  if (!redirect.from && !redirect.to) return "Say which address goes where.";
  if (!redirect.from.startsWith("/")) return "The old address is a path of this app, such as /old-blog/*.";
  if (/\s/.test(redirect.from) || /\s/.test(redirect.to)) return "An address has no spaces.";
  if (!/^(\/|https?:\/\/.)/.test(redirect.to)) return "The new address is a path, or starts with https://.";
  if (redirect.from === redirect.to) return "It leads to itself.";
  return all.some((other) => other !== redirect && other.from === redirect.from) ? "This address is redirected already." : null;
}

/** Redirects written as lines: from, to and maybe the status, apart by spaces, tabs or an arrow. */
export function readRedirects(text: string): { redirects: Redirect[]; wrong: string[] } {
  const redirects: Redirect[] = [];
  const wrong: string[] = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    if (!line) continue;
    const [from, to = "", status, more] = line.split(/\s*(?:->|→|=>|[\s,;]+)\s*/).filter(Boolean);
    const redirect = { from, to, ...(status && status !== "301" ? { status: Number(status) } : {}) };
    if (more || (status && !/^30[1278]$/.test(status)) || redirectProblem(redirect, [])) wrong.push(line);
    else redirects.push(redirect);
  }
  return { redirects, wrong };
}

const some = (rules: readonly Rule[] | undefined, test: (rule: Rule) => boolean): boolean => (rules ?? []).some((rule) => test(rule) || some(rule.rules, test));

/** Why the draft cannot be applied yet, or null. */
export function sourceProblem(source: Source): string | null {
  const ids = idsOf(source.rules);
  if (ids.some((id) => idProblem(id, ids))) return "The name of a rule cannot be used";
  if (some(source.rules, (rule) => !rule.select && ELEMENT.some((op) => op.key in rule))) return "A rule changes an element and does not say which";
  if ((source.redirects ?? []).some((r) => redirectProblem(r, source.redirects ?? []))) return "A redirect is not complete";
  if (source.translations && languageProblem(source.translations.source ?? "")) return "Say which language the site is written in";
  return null;
}

/** The parts of the file that were changed, for the line above the buttons. */
export function changedParts(before: Source, after: Source): string[] {
  const words: Record<string, string> = { rules: "page rules", redirects: "redirects", translations: "languages", performance: "performance" };
  const [a, b] = [cleanSource(before), cleanSource(after)];
  const differs = (key: string): boolean => JSON.stringify(a[key] ?? null) !== JSON.stringify(b[key] ?? null);
  const parts = Object.keys(words).filter((key) => differs(key) && !(isEmpty(a[key]) && isEmpty(b[key])));
  const others = [...new Set([...Object.keys(a), ...Object.keys(b)])].some((key) => !(key in words) && differs(key));
  return [...parts.map((key) => words[key]), ...(others ? ["other settings"] : [])];
}

/** Reads what someone typed as JSON; it has to be an object. */
export function readObject<T extends object>(text: string): { value: T } | { problem: string } {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return { value: value as T };
    return { problem: "It has to be one object: { … }" };
  } catch (e) {
    return { problem: e instanceof Error ? e.message : String(e) };
  }
}
