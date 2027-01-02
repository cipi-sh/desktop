/** What a request expects of its answer, and what it takes from it. */
import type { Exchange } from "../backend";
import type { Capture, Check } from "./model";
import { shown, valueAt } from "./values";

export interface Result {
  text: string;
  ok: boolean;
  /** What was there instead. */
  found: string;
}

const HOW: Record<Check["how"], string> = { is: "is", not: "is not", has: "contains", exists: "is there", missing: "is not there", below: "is below", above: "is above" };
const headerOf = (answer: Exchange, name: string): string | undefined => answer.headers.find(([n]) => n.toLowerCase() === name.trim().toLowerCase())?.[1];

export function jsonOf(answer: Pick<Exchange, "body">): unknown {
  try {
    return JSON.parse(answer.body);
  } catch {
    return undefined;
  }
}

export function describe(check: Check): string {
  const what = { status: "Status", time: "Time", header: `Header ${check.at}`, value: check.at || "The answer", text: "Body" }[check.kind];
  const value = ["exists", "missing"].includes(check.how) ? "" : ` ${check.value}${check.kind === "time" ? " ms" : ""}`;
  return `${what} ${HOW[check.how]}${value}`;
}

export function runChecks(checks: readonly Check[], answer: Exchange, fill: (text: string) => string = (t) => t): Result[] {
  const json = checks.some((c) => c.kind === "value") ? jsonOf(answer) : undefined;
  return checks.map((written): Result => {
    const check = { ...written, value: fill(written.value), at: fill(written.at) };
    const found =
      check.kind === "status" ? String(answer.status) : check.kind === "time" ? String(answer.timing.total) : check.kind === "header" ? headerOf(answer, check.at) : check.kind === "text" ? answer.body : valueAt(json, check.at);
    return { text: describe(check), ok: holds(check, found), found: shown(found).slice(0, 200) };
  });
}
function holds({ kind, how, value }: Check, found: unknown): boolean {
  const text = shown(found);
  switch (how) {
    case "exists": return found !== undefined;
    case "missing": return found === undefined;
    case "is": return kind === "status" ? status(text, value) : text === value.trim();
    case "not": return kind === "status" ? !status(text, value) : text !== value.trim();
    case "has": return Array.isArray(found) ? found.some((v) => shown(v) === value.trim()) : text.includes(value);
    case "below": return Number(text) < Number(value);
    case "above": return Number(text) > Number(value);
  }
}
/** `2xx` and `200,201` as well as `200`. */
const status = (found: string, wanted: string): boolean => wanted.split(/[\s,]+/).filter(Boolean).some((w) => new RegExp(`^${w.replace(/x/gi, "\\d").replace(/[^\d\\d]/g, "")}$`).test(found));

/** The variables to set, from an answer. Those that are not in it are `lost`. */
export function capture(captures: readonly Capture[], answer: Exchange): { set: { name: string; value: string }[]; lost: string[] } {
  const json = jsonOf(answer);
  const set: { name: string; value: string }[] = [];
  const lost: string[] = [];
  for (const { from, at, into } of captures) {
    if (!into.trim()) continue;
    const found = from === "header" ? headerOf(answer, at) : valueAt(json, at);
    if (found === undefined || found === null) lost.push(into);
    else set.push({ name: into.trim(), value: shown(found) });
  }
  return { set, lost };
}

/** A name that seems to hold a secret: what is captured in it is kept as one. */
export const seemsSecret = (name: string): boolean => /(token|secret|password|passwd|api_?key|jwt|bearer|credential|session)/i.test(name);
