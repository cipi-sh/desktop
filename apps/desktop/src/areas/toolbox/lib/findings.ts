/** What a check found, and how the findings of a check add up. */
export type Verdict = "pass" | "warn" | "fail" | "info";

export interface Finding {
  id: string;
  verdict: Verdict;
  title: string;
  /** Why it matters, or what was found. */
  why?: string;
  /** What to do about it. */
  fix?: string;
  /** What it was found in: addresses, names, a header. */
  examples?: string[];
  /** How much it counts in the score. */
  weight: number;
}

export interface Group {
  id: string;
  title: string;
  findings: Finding[];
}

type More = Partial<Omit<Finding, "id" | "verdict" | "title">>;

/** Collects the findings of one subject. */
export class Findings {
  readonly list: Finding[] = [];

  add(verdict: Verdict, id: string, title: string, more: More = {}): void {
    this.list.push({ id, verdict, title, weight: 1, ...more });
  }
  pass(id: string, title: string, more?: More): void {
    this.add("pass", id, title, more);
  }
  warn(id: string, title: string, more?: More): void {
    this.add("warn", id, title, more);
  }
  fail(id: string, title: string, more?: More): void {
    this.add("fail", id, title, more);
  }
  /** Something to know, which counts for nothing. */
  info(id: string, title: string, more?: More): void {
    this.add("info", id, title, more);
  }
}

const WORTH: Record<Verdict, number> = { pass: 1, warn: 0.5, fail: 0, info: 0 };
const ORDER: Record<Verdict, number> = { fail: 0, warn: 1, info: 2, pass: 3 };

/** From 0 to 100, or nothing when there was nothing to judge. */
export function score(findings: readonly Finding[]): number | null {
  const judged = findings.filter((f) => f.verdict !== "info");
  const all = judged.reduce((sum, f) => sum + f.weight, 0);
  if (!all) return null;
  return Math.round((100 * judged.reduce((sum, f) => sum + f.weight * WORTH[f.verdict], 0)) / all);
}

/** What to look at first comes first: broken, then doubtful, by weight. */
export function byUrgency(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || b.weight - a.weight);
}

export function count(findings: readonly Finding[], verdict: Verdict): number {
  return findings.filter((f) => f.verdict === verdict).length;
}

const MARK: Record<Verdict, string> = { fail: "Fix", warn: "Improve", info: "Note", pass: "OK" };

/** The whole report as Markdown, for an issue or a message. */
export function toMarkdown(title: string, groups: readonly Group[]): string {
  const out = [`# ${title}`, ""];
  for (const group of groups) {
    const points = score(group.findings);
    out.push(`## ${group.title}${points === null ? "" : ` (${points}/100)`}`, "");
    for (const f of byUrgency(group.findings)) {
      out.push(`- **${MARK[f.verdict]}**: ${f.title}`);
      if (f.verdict === "pass") continue;
      if (f.why) out.push(`  - ${f.why}`);
      if (f.fix) out.push(`  - What to do: ${f.fix}`);
      if (f.examples?.length) out.push(`  - ${f.examples.map((e) => `\`${e}\``).join(", ")}`);
    }
    out.push("");
  }
  return out.join("\n").trimEnd() + "\n";
}
