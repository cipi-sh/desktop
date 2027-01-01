/** What a pattern finds in a text. Runs in a worker: see `regex.worker.ts`. */
export interface Match {
  text: string;
  at: number;
  /** By number, with the name of those that have one. */
  groups: { name: string; text: string | null }[];
}

export interface Found {
  matches: Match[];
  /** There are more than are shown. */
  more: boolean;
  /** The text with what replaces the matches, when there is something to. */
  replaced: string | null;
}

export interface Search {
  pattern: string;
  flags: string;
  text: string;
  replacement: string | null;
}

const MOST = 500;

/** `/\d+/i` as PHP and Laravel write it is taken apart; anything else is the
 *  pattern itself. */
export function readPattern(typed: string, flags: string): { pattern: string; flags: string } {
  const found = /^([/#~%!])(.+)\1([a-zA-Z]*)$/s.exec(typed.trim());
  if (!found) return { pattern: typed, flags };
  const given = [...(found[3] ?? "")];
  const wrong = given.filter((f) => !"imsu".includes(f));
  if (wrong.length) throw new Error(`The modifier ${wrong[0]} is of PHP, and is not here.`);
  const [delimiter, pattern] = [found[1]!, found[2]!];
  return { pattern: delimiter === "/" ? pattern : pattern.split(`\\${delimiter}`).join(delimiter), flags: [...new Set([...flags, ...given])].join("") };
}

/** Most of PHP's syntax is the same. What is not gets a name, instead of "Invalid
 *  group". */
export function onlyInPhp(pattern: string): string | null {
  const known: [RegExp, string][] = [
    [/\(\?P?>|\(\?>/, "(?>…) atomic groups"],
    [/[*+?}]\+/, "possessive quantifiers such as ++"],
    [/\(\?R\)|\(\?\d+\)|\(\?&/, "recursion"],
    [/\\[AzZGKRhH]/, "\\A, \\z, \\K, \\R and the like"],
    [/\[:\w+:\]/, "[:alpha:] classes"],
  ];
  return known.find(([is]) => is.test(pattern.replace(/\\\\/g, "")))?.[1] ?? null;
}

/** The names of the groups, each at its number. A bracket after a backslash or in
 *  a class is a character, and `(?:` and the like take no number. */
function namesOf(pattern: string): (string | undefined)[] {
  const names: (string | undefined)[] = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") i++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "(" && !inClass) {
      const name = /^\(\?<([\w$]+)>/.exec(pattern.slice(i))?.[1];
      if (name || pattern[i + 1] !== "?") names.push(name);
    }
  }
  return names;
}

export function run({ pattern, flags, text, replacement }: Search): Found {
  // `(?P<name>…)` is the PHP way of naming a group.
  const ours = pattern.replace(/\(\?P</g, "(?<");
  const names = namesOf(ours);
  const expression = new RegExp(ours, [...new Set([...flags.replace("g", ""), "g"])].join(""));
  const matches: Match[] = [];
  let more = false;
  for (const m of text.matchAll(expression)) {
    if (matches.length === MOST) {
      more = true;
      break;
    }
    matches.push({
      text: m[0],
      at: m.index,
      groups: m.slice(1).map((value, i) => ({ name: names[i] ? `${i + 1} ${names[i]}` : String(i + 1), text: value ?? null })),
    });
  }
  return { matches, more, replaced: replacement === null ? null : text.replace(expression, (...found: unknown[]) => fill(replacement, found)) };
}

/** What takes the place of a match, read as `preg_replace` does: `$1`, `\1` and
 *  `${1}` are a group and 0 is the whole match. Everything else is itself, also
 *  `$$` and `$&`, which mean something to JavaScript. */
function fill(replacement: string, found: unknown[]): string {
  const names = found[found.length - 1];
  const groups = found.slice(0, found.findIndex((part, i) => i > 0 && typeof part === "number")) as (string | undefined)[];
  return replacement.replace(/\\(\d{1,2})|\$(\d{1,2})|\$\{(\d{1,2})\}|\$<(\w+)>/g, (_, a?: string, b?: string, c?: string, name?: string) =>
    name ? ((names as Record<string, string | undefined> | undefined)?.[name] ?? "") : (groups[Number(a ?? b ?? c)] ?? ""),
  );
}
