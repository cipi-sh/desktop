/** What a pattern finds in a text. Runs in a worker: see `regex.worker.ts`. */
export interface Match {
  text: string;
  at: number;
  /** By number, then by name. */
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

export function run({ pattern, flags, text, replacement }: Search): Found {
  // `(?P<name>…)` is the PHP way of naming a group.
  const expression = new RegExp(pattern.replace(/\(\?P</g, "(?<"), [...new Set([...flags.replace("g", ""), "g"])].join(""));
  const matches: Match[] = [];
  let more = false;
  for (const m of text.matchAll(expression)) {
    if (matches.length === MOST) {
      more = true;
      break;
    }
    const names = new Map(Object.entries(m.groups ?? {}).map(([name, value]) => [name, value]));
    matches.push({
      text: m[0],
      at: m.index,
      groups: [...m.slice(1).map((value, i) => ({ name: String(i + 1), text: value ?? null })), ...[...names].map(([name, value]) => ({ name, text: value ?? null }))],
    });
  }
  // PHP writes \1 or ${1} for what JavaScript writes $1.
  const written = replacement?.replace(/\\(\d)/g, "$$$1").replace(/\$\{(\d+)\}/g, "$$$1");
  return { matches, more, replaced: written === undefined ? null : text.replace(expression, written) };
}
