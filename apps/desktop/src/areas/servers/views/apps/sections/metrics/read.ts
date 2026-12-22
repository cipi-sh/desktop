/** What the server measured of an app, in the shape the page shows. */
import { rounded, type Collector, type SeriesOf } from "../../../../lib/metrics";
import type { Point } from "../../../../ui/charts/scale";
import type { UptimeDay } from "../../../../ui/charts/uptime";
import type { Tone } from "../../../../ui/Status.vue";
import { milliseconds } from "../parts/numbers";

export const NAMES = ["cpu", "mem_mb", "req", "http_5xx", "http_ms", "http_ok", "fpm_procs", "fpm_max", "fpm_saturated", "workers_up", "workers_total"] as const;
export type Name = (typeof NAMES)[number];

export type SeriesReply = SeriesOf<Name>;

export interface Overview {
  collector: Collector;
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

export interface Stat {
  label: string;
  value: string;
  note: string;
  tone?: Tone;
}

export function statsOf(own: OwnMetrics | null, memory: (mb: number) => string): Stat[] {
  const v = own?.values ?? {};
  const known = (value: number | null | undefined): value is number => value !== null && value !== undefined;
  const say = (value: number | null | undefined, text: (n: number) => string): string => (known(value) ? text(value) : "-");
  const failing = known(v.http_ok) && v.http_ok === 0;
  return [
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
}

/** The number of a threshold, when it stood still: the last one known. */
export const lastOf = (points: readonly Point[] | undefined): number | null => [...(points ?? [])].reverse().find((p) => p[1] !== null)?.[1] ?? null;
export const anyOf = (points: readonly Point[] | undefined): boolean => (points ?? []).some((p) => (p[1] ?? 0) > 0);
