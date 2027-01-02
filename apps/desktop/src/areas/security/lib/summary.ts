/** What the reports say, counted and put in order. */
import { SEVERITIES, type Finding, type Report, type Severity, type Stage, type Watch } from "../backend";

/** A problem of this computer that nobody said to leave alone. */
export const counts = (f: Finding): boolean => !f.ignored && !f.online;
export const open = (report: Report | null | undefined): Finding[] => (report?.findings ?? []).filter(counts);
const serious = (f: Finding): boolean => f.severity === "critical" || f.severity === "high";

/** What arrived since the user last looked. The first time it is all there is. */
export const unseen = (report: Report | null | undefined): Finding[] => open(report).filter((f) => !f.seen);
export const pressing = (report: Report | null | undefined): Finding[] => open(report).filter(serious);

export function tally(findings: readonly Finding[]): Record<Severity, number> {
  const out: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) out[f.severity]++;
  return out;
}
export const worst = (findings: readonly Finding[]): Severity | null => SEVERITIES.find((s) => findings.some((f) => f.severity === s)) ?? null;
export const inStage = (findings: readonly Finding[], stage: Stage): Finding[] => findings.filter((f) => f.stage === stage);

export interface Group {
  id: "now" | "soon" | "know";
  title: string;
  findings: Finding[];
}
/** By what there is to do, and not by a colour. */
export function groups(findings: readonly Finding[]): Group[] {
  const all: Group[] = [
    { id: "now", title: "Fix these", findings: findings.filter(serious) },
    { id: "soon", title: "Have a look", findings: findings.filter((f) => f.severity === "medium") },
    { id: "know", title: "Good to know", findings: findings.filter((f) => f.severity === "low") },
  ];
  return all.filter((g) => g.findings.length);
}

/** The site whose turn comes first, and when, in seconds. */
export function nextTurn(watch: Watch, sites: readonly string[], reports: Record<string, Report>): { site: string; at: number } | null {
  if (!watch.on) return null;
  const turns = sites.filter((s) => !watch.skip.includes(s)).map((site) => ({ site, at: (reports[site]?.ended ?? 0) + (reports[site] ? watch.every * 3600 : 0) }));
  return turns.sort((a, b) => a.at - b.at)[0] ?? null;
}

/** "in 2 hours", "in a minute". */
export function humaniseIn(at: number, now = Date.now() / 1000): string {
  const minutes = Math.round((at - now) / 60);
  if (minutes < 2) return "in a minute";
  if (minutes < 60) return `in ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return hours === 1 ? "in an hour" : `in ${hours} hours`;
  return `in ${Math.round(hours / 24)} days`;
}

export const STAGE_NAMES: Record<Stage, { title: string; text: string }> = {
  dependencies: { title: "Packages", text: "Known vulnerabilities, versions nobody fixes any more, plugins taken down" },
  secrets: { title: "Secrets", text: "Keys and passwords written in the code, or kept by Git" },
  settings: { title: "Settings", text: ".env, wp-config.php and who can write to the files" },
  code: { title: "Code", text: "What the site does with what a visitor sends, and traces of a break-in" },
  exposure: { title: "From outside", text: "What it answers to somebody who should not ask" },
};
export const SEVERITY_NAMES: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
export const CAUSES = { asked: "you asked", time: "it was time", change: "something in it changed" } as const;

export const problems = (n: number): string => (n === 1 ? "1 problem" : `${n} problems`);
