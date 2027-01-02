/** How things are said and drawn all over the area. */
import type { SiteEntry } from "@/ipc/types";

import type { App, Entry, Fault, Frame, Level, Thrown } from "../api";

export const APP_NAMES: Record<App, string> = { laravel: "Laravel", symfony: "Symfony", wordpress: "WordPress", codeigniter: "CodeIgniter", cakephp: "CakePHP", drupal: "Drupal", php: "PHP", node: "Node", go: "Go", rust: "Rust", python: "Python", ruby: "Ruby", other: "" };

export const LEVEL_NAMES: Record<Level, string> = { debug: "Debug", info: "Info", notice: "Notice", warning: "Warning", error: "Error", critical: "Critical" };
export const LEVEL_TEXT: Record<Level, string> = { debug: "text-faint", info: "text-muted-foreground", notice: "text-muted-foreground", warning: "text-warning", error: "text-destructive", critical: "text-destructive" };

/** `App\Exceptions\Refused` is known by its last word. */
export const shortName = (name: string): string => name.split(/[\\.]|::/).pop() || name;
export const titleOf = (t: Thrown): string => (t.class ? shortName(t.class) : t.message);
export const placeOf = (t: { file: string; line: number }): string => (t.file ? `${t.file}${t.line ? `:${t.line}` : ""}` : "");

export const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n.toLocaleString("en-US")} times`);
export const many = (n: number, one: string, more = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;

/** In how long: `in 5 min`. What should have been done already is late. */
export function until(at: number | null, now: number): string {
  if (at === null) return "";
  const s = Math.round((at - now) / 1000);
  if (s < -90) return "late";
  if (s < 60) return "now";
  const m = Math.round(s / 60);
  if (m < 60) return `in ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `in ${h} h` : `in ${Math.round(h / 24)} days`;
}

export const clock = (at: number | null): string => (at === null ? "" : new Date(at).toLocaleTimeString("en-GB"));
export const moment = (at: number | null): string => (at === null ? "" : new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
/** With the day, when it is not today's. */
export const clockOrDay = (at: number | null, now = Date.now()): string => (at !== null && new Date(at).toDateString() !== new Date(now).toDateString() ? moment(at) : clock(at));

/** What is asked of the assistant: what happened, and where to look. */
export function askAbout(what: { thrown: Thrown; site: string; count?: number }, entry: Pick<Entry, "stack" | "context"> | null): string {
  const { thrown: t } = what;
  const steps = (entry?.stack ?? []).filter((f: Frame) => f.ours).slice(0, 12);
  return [
    `This error happens in this project${what.count && what.count > 1 ? `, ${times(what.count)} so far` : ""}. Find why, and fix it.`,
    "",
    `${t.class ? `${t.class}: ` : ""}${t.message}`,
    ...(t.file ? [`at ${placeOf(t)}`] : []),
    ...(steps.length ? ["", "How it got there, last call first:", ...steps.map((f) => `- ${placeOf(f)}${f.call ? ` ${f.call}` : ""}`)] : []),
  ].join("\n");
}

/** The sites in the order they are listed in everywhere. */
export const inOrder = (sites: readonly SiteEntry[]): SiteEntry[] => [...sites].sort((a, b) => a.name.localeCompare(b.name));

/** What was put away until it happens again. */
const KEY = "cipi.observe.hidden";
export function hiddenFaults(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as Record<string, number>;
  } catch {
    return {};
  }
}
export function hideFault(f: Fault, hide: boolean): Record<string, number> {
  const all = hiddenFaults();
  if (hide) all[f.key] = f.last ?? Date.now();
  else delete all[f.key];
  // Those of a month ago are not in any log that is read.
  const old = Date.now() - 30 * 86_400_000;
  const kept = Object.fromEntries(Object.entries(all).filter(([, at]) => at > old));
  localStorage.setItem(KEY, JSON.stringify(kept));
  return kept;
}
export const isHidden = (f: Fault, hidden: Record<string, number>): boolean => (hidden[f.key] ?? -1) >= (f.last ?? 0);
