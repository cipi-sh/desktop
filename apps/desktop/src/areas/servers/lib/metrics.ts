/** What the server measures every minute, in the shapes the charts take. */
import type { Marker, Point } from "../ui/charts/scale";
import type { UptimeDay } from "../ui/charts/uptime";
import type { Tone } from "../ui/Status.vue";
import { flag, num } from "./format";

export const RANGES = [
  { value: "1h", label: "1 h" },
  { value: "6h", label: "6 h" },
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 d" },
  { value: "30d", label: "30 d" },
] as const;

export interface Collector {
  sqlite?: boolean;
  enabled?: boolean;
  last_run?: number | null;
}
export interface MetricEvent {
  ts: number;
  source: string;
  subject?: string | null;
  status: "ok" | "warn" | "crit";
  summary: string;
}
export interface SeriesOf<Name extends string> {
  from: number;
  to: number;
  step: number;
  series: Partial<Record<Name, Point[]>>;
}
export interface AppUptime {
  app: string;
  days: UptimeDay[];
  uptime: number | null;
  checks?: number;
  down_minutes?: number;
  avg_ms?: number | null;
  incidents?: number;
}

export const EVENT_TONES: Record<MetricEvent["status"], Tone> = { ok: "ok", warn: "warn", crit: "bad" };
export const sentence = (text: string): string => {
  const said = text.replace(/ — /g, ": ");
  return said ? said[0]?.toUpperCase() + said.slice(1) : "";
};
export const rounded = (value: number): string => (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10).toLocaleString("en-US");

/** Deploys and incidents, as marks on the charts. */
export function markersOf(events: readonly MetricEvent[]): Marker[] {
  return events.map((e) => ({ t: e.ts, kind: e.status === "crit" ? "crit" : e.source === "deploy" ? "deploy" : e.status, label: sentence(e.summary) }));
}

/** What the page says above the charts when they cannot be trusted, or cannot be there. */
export function trouble(collector: Collector, now: number): { text: string; command: string | null; act: "install" | "enable" | "look" } | null {
  if (collector.sqlite === false) return { text: "Nothing is measured: the server has no sqlite3, which keeps the numbers. Install it on the server.", command: "sudo apt-get install -y sqlite3", act: "install" };
  if (collector.enabled === false) return { text: "Nothing new is measured: the collector is off. What was measured before is kept.", command: null, act: "enable" };
  if (collector.last_run && now - collector.last_run > 600) {
    return { text: `No new measurement for ${Math.round((now - collector.last_run) / 60)} minutes: the numbers below are old. Check that cron runs on the server.`, command: "systemctl status cron", act: "look" };
  }
  return null;
}

export interface AppMetrics {
  app: string;
  suspended?: boolean;
  health?: { url?: string; expect?: number } | null;
  values?: Record<string, number | null | undefined>;
  uptime?: Partial<Record<"24h" | "7d" | "30d", number | null>>;
  spark?: { req?: number[] };
}

/** Whether an app answers, from its last probe. */
export function answering(a: AppMetrics): { tone: Tone; word: string } {
  if (a.suspended) return { tone: "idle", word: "Suspended" };
  if (!a.health) return { tone: "idle", word: "Not checked" };
  const ok = a.values?.http_ok;
  if (ok === null || ok === undefined) return { tone: "idle", word: "No answer yet" };
  const ms = num(a.values?.http_ms);
  return flag(ok) ? { tone: ms !== null && ms > 1000 ? "warn" : "ok", word: ms === null ? "Answers" : `${rounded(ms)} ms` } : { tone: "bad", word: `Down${a.values?.http_code ? `, HTTP ${a.values.http_code}` : ""}` };
}
