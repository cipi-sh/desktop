/** What the server measured of an app, in the shape the page shows. */
import type { Marker, Point } from "../../../../ui/charts/scale";
import { percentText, uptimeTone, type UptimeDay } from "../../../../ui/charts/uptime";
import type { Tone } from "../../../../ui/Status.vue";
import type { Stat } from "../parts/Stats.vue";

export const RANGES = [
  { value: "1h", label: "1 h" },
  { value: "6h", label: "6 h" },
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 d" },
  { value: "30d", label: "30 d" },
] as const;

export const NAMES = ["cpu", "mem_mb", "req", "http_5xx", "http_ms", "http_ok", "fpm_procs", "fpm_max", "fpm_saturated", "workers_up", "workers_total"] as const;
export type Name = (typeof NAMES)[number];

export interface SeriesReply {
  from: number;
  to: number;
  step: number;
  series: Partial<Record<Name, Point[]>>;
}

export interface Overview {
  collector: { sqlite?: boolean; enabled?: boolean; last_run?: number | null };
  apps: {
    app: string;
    suspended?: boolean;
    health?: { url: string; expect: number } | null;
    values?: Partial<Record<Name | "http_code", number | null>>;
    uptime?: Partial<Record<"24h" | "7d" | "30d", number | null>>;
  }[];
}
export type OwnMetrics = Overview["apps"][number];

export interface Uptime {
  uptime: number | null;
  checks: number;
  down_minutes: number;
  avg_ms: number | null;
  incidents: number;
  days: UptimeDay[];
}

export interface MetricEvent {
  ts: number;
  source: string;
  status: "ok" | "warn" | "crit";
  summary: string;
}

export const milliseconds = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1).replace(/\.0$/, "")} s` : `${Math.round(ms)} ms`);
export const rounded = (value: number): string => (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10).toLocaleString("en-US");

/** What the page says above the charts when they cannot be trusted, or cannot be there. */
export function trouble(collector: Overview["collector"], now: number): { text: string; act: "install" | "enable" | "look" } | null {
  if (collector.sqlite === false) return { text: "Nothing is measured: the server has no sqlite3, which keeps the numbers.", act: "install" };
  if (collector.enabled === false) return { text: "Nothing new is measured: the collector is off on this server.", act: "enable" };
  if (collector.last_run && now - collector.last_run > 600) {
    return { text: `No new measurement for ${Math.round((now - collector.last_run) / 60)} minutes. The numbers below are old.`, act: "look" };
  }
  return null;
}

const uptimeStat = (pct: number | null | undefined): Tone | undefined => ({ ok: undefined, none: undefined, warn: "warn" as const, bad: "bad" as const })[uptimeTone(pct ?? null)];

export function statsOf(own: OwnMetrics | null, memory: (mb: number) => string): Stat[] {
  const v = own?.values ?? {};
  const known = (value: number | null | undefined): value is number => value !== null && value !== undefined;
  const say = (value: number | null | undefined, text: (n: number) => string): string => (known(value) ? text(value) : "-");
  const failing = known(v.http_ok) && v.http_ok === 0;
  const stats: Stat[] = [
    {
      label: "Response",
      value: failing ? "Down" : say(v.http_ms, milliseconds),
      note: own?.health ? (!known(v.http_code) ? "not checked yet" : v.http_code === own.health.expect ? `HTTP ${v.http_code}` : `HTTP ${v.http_code}, ${own.health.expect} expected`) : "no health check",
      tone: failing ? "bad" : known(v.http_ms) && v.http_ms > 1000 ? "warn" : undefined,
    },
    { label: "Requests", value: say(v.req, (n) => `${rounded(n)}/min`), note: known(v.http_5xx) ? (v.http_5xx > 0 ? `${rounded(v.http_5xx)} errors/min` : "no errors") : "", tone: (v.http_5xx ?? 0) > 0 ? "bad" : undefined },
    { label: "CPU", value: say(v.cpu, (n) => `${rounded(n)}%`), note: "of one core" },
    {
      label: "Memory",
      value: say(v.mem_mb, memory),
      note: known(v.fpm_max) && v.fpm_max > 0 ? `${v.fpm_procs ?? 0} of ${v.fpm_max} PHP processes` : "",
      tone: (v.fpm_saturated ?? 0) > 0 ? "warn" : undefined,
    },
  ];
  if (own?.health) stats.push({ label: "Uptime, 30 days", value: percentText(own.uptime?.["30d"]), note: `24 h ${percentText(own.uptime?.["24h"])}, 7 d ${percentText(own.uptime?.["7d"])}`, tone: uptimeStat(own.uptime?.["24h"]) });
  return stats;
}

/** Deploys and incidents, as marks on the charts. */
export function markersOf(events: readonly MetricEvent[]): Marker[] {
  return events.map((e) => ({ t: e.ts, kind: e.status === "crit" ? "crit" : e.source === "deploy" ? "deploy" : e.status, label: sentence(e.summary) }));
}

export const sentence = (text: string): string => (text ? text[0].toUpperCase() + text.slice(1) : "");
export const TONES: Record<MetricEvent["status"], Tone> = { ok: "ok", warn: "warn", crit: "bad" };

/** The number of a threshold, when it stood still: the last one known. */
export const lastOf = (points: readonly Point[] | undefined): number | null => [...(points ?? [])].reverse().find((p) => p[1] !== null)?.[1] ?? null;
export const anyOf = (points: readonly Point[] | undefined): boolean => (points ?? []).some((p) => (p[1] ?? 0) > 0);
