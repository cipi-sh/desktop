import { str } from "../../../lib/format";

/** `published`, `failed` and `rollback` are the ledger's words. */
export interface AuditRecord {
  seq?: number;
  ts?: string;
  event?: string;
  release?: string;
  commit?: string;
  subject?: string;
  origin?: string;
  trigger?: string;
  operator?: string;
  ip?: string;
  /** What the app's own code said of who asked; the server did not check it. */
  claimed?: { actor?: string; source?: string; ip?: string } | null;
}
export interface Run {
  result?: string;
  kind?: string;
  release?: string;
  duration?: number;
  trigger?: string;
  branch?: string;
  from_release?: string;
  started_at?: string;
  finished_at?: string;
  commit?: string;
  subject?: string;
}
interface Ending {
  event: string;
  release: string;
}
export interface LogPart extends Ending {
  from: number;
  to: number;
}

const START = /^(?:\[[^\]]*\]\s*)?===== deploy start\s+app=\S+ trigger=\S+ branch=\S+ from-release=\S+ =====/;
const END = /^(?:\[[^\]]*\]\s*)?===== deploy (ROLLBACK )?(OK|FAILED)\s+app=\S+ release=(\S+) duration=\d+s exit=-?\d+ =====/;

/** The deploys a log holds, oldest first, each with its first and last line.
 *  What is written after the end (the last steps, the healthcheck) is part of
 *  it, up to the start of the next. */
export function partsOf(lines: readonly string[]): LogPart[] {
  const marks: { start: boolean; index: number; event: string; release: string }[] = [];
  lines.forEach((line, index) => {
    if (START.test(line)) marks.push({ start: true, index, event: "", release: "" });
    const end = END.exec(line);
    if (end) marks.push({ start: false, index, event: end[1] ? "rollback" : end[2] === "OK" ? "published" : "failed", release: end[3] ?? "" });
  });
  const parts: LogPart[] = [];
  let start: number | null = null;
  let previous = -1;
  marks.forEach((mark, i) => {
    if (mark.start) {
      start = mark.index;
      return;
    }
    const next = marks[i + 1];
    const to = !next ? lines.length - 1 : next.start ? next.index - 1 : mark.index;
    parts.push({ event: mark.event, release: mark.release, from: start ?? previous + 1, to });
    previous = mark.index;
    start = null;
  });
  return parts;
}

/** The lines of the deploy that runs, or was cut short. */
export function currentPart(lines: readonly string[]): string[] {
  return lines.slice(lines.reduce((last, line, index) => (START.test(line) ? index : last), 0));
}

/** Which ending belongs to which record of the ledger (newest first): its
 *  index, by the index of the record. The end of a failed deploy names the
 *  release that stayed live, the ledger the one that was being built. */
export function match(records: readonly AuditRecord[], endings: readonly Ending[]): Map<number, number> {
  const found = new Map<number, number>();
  const used = new Set<number>();
  records.forEach((record, index) => {
    const release = str(record.release);
    const event = record.event || "published";
    if (!release || release === "?") return;
    const wanted = [release];
    if (event === "failed") {
      const live = records.slice(index + 1).find((older) => ["published", "rollback"].includes(str(older.event)) && older.release && older.release !== "?");
      wanted.push(live ? str(live.release) : /^\d+$/.test(release) && Number(release) > 1 ? String(Number(release) - 1) : release);
    }
    for (let i = endings.length - 1; i >= 0; i--) {
      const ending = endings[i];
      if (ending && !used.has(i) && ending.event === event && wanted.includes(ending.release)) {
        found.set(index, i);
        used.add(i);
        break;
      }
    }
  });
  return found;
}

export interface Deploy {
  key: string;
  event: "published" | "failed" | "rollback";
  release: string;
  /** The one visitors get now. */
  live: boolean;
  at: string;
  took: number | null;
  commit: string;
  subject: string;
  trigger: string;
  branch: string;
  origin: string;
  by: string;
  ip: string;
  claimed: string;
  record: AuditRecord;
}

const eventOf = (run: Run): string => (run.kind === "rollback" ? "rollback" : run.result === "ok" ? "published" : "failed");
/** As the server's ledger tells it, or as its log does where there is none. */
const recordOf = (run: Run, index: number): AuditRecord => ({ ...run, seq: -index - 1, ts: run.finished_at ?? run.started_at, event: eventOf(run) });

/** The deploys of an app, newest first: who and what from the ledger, how
 *  long it took from the log. `records` come oldest first. */
export function deploysOf(records: readonly AuditRecord[] | null, runs: readonly Run[]): Deploy[] {
  const newest = records?.length ? [...records].reverse() : runs.map(recordOf);
  const ends = [...runs].reverse();
  const pairs = match(newest, ends.map((run) => ({ event: eventOf(run), release: str(run.release) })));
  const live = newest.findIndex((record) => record.event === "published" || record.event === "rollback");
  return newest.map((record, index) => {
    const run = ends[pairs.get(index) ?? -1];
    const claimed = record.claimed ?? {};
    const said = [claimed.actor, claimed.source ? `through ${claimed.source}` : "", claimed.ip ? `from ${claimed.ip}` : ""].filter(Boolean).join(" ");
    return {
      key: `${record.seq ?? ""}/${record.ts ?? index}`,
      event: record.event === "failed" || record.event === "rollback" ? record.event : "published",
      release: str(record.release).replace("?", ""),
      live: index === live,
      at: str(record.ts),
      took: typeof run?.duration === "number" ? run.duration : null,
      commit: str(record.commit || run?.commit).slice(0, 7),
      subject: str(record.subject || run?.subject),
      trigger: str(record.trigger || run?.trigger),
      branch: str(run?.branch),
      origin: str(record.origin),
      by: str(record.operator) || str(claimed.actor),
      ip: str(record.ip) || str(claimed.ip),
      claimed: said && !record.operator ? `${said}, as the app reports it` : "",
      record,
    };
  });
}

/** The last one's time, and the average, of those that went live. */
export function times(deploys: readonly Deploy[]): { last: number; average: number; count: number } | null {
  const took = deploys.filter((deploy) => deploy.event === "published" && deploy.took !== null).map((deploy) => deploy.took as number);
  return took.length ? { last: took[0] as number, average: Math.round(took.reduce((sum, n) => sum + n, 0) / took.length), count: took.length } : null;
}
