/** What was counted of an app's visitors, and what of them is kept. */
import type { Point } from "../../../../ui/charts/scale";

export interface Counted {
  key: string;
  requests: number;
  bytes: number;
}
export interface Totals {
  visitors: number;
  new_visitors: number;
  returning_visitors: number;
  pages: number;
  requests: number;
  bots: number;
  bytes: number;
  s2xx?: number;
  s3xx?: number;
  s4xx?: number;
  s5xx: number;
  avg_ms?: number | null;
}
export interface Bucket {
  t: string;
  visitors?: number;
  new_visitors?: number;
  returning_visitors?: number;
  requests?: number;
  bots?: number;
  not_found_or_refused?: number;
  errors?: number;
}
export interface Report {
  empty?: boolean;
  first_day?: string | null;
  from: string;
  to: string;
  step?: "hour" | "day";
  totals?: Totals | null;
  previous?: (Partial<Totals> & { from: string; to: string }) | null;
  timeline?: Bucket[];
  statuses?: Counted[];
  paths?: Counted[];
  countries?: Counted[];
  referrers?: Counted[];
  ips?: Counted[];
  browsers?: Counted[];
  systems?: Counted[];
  devices?: Counted[];
  geo?: boolean;
  settings?: { ip_days?: number };
  collected_at?: string | null;
  known_visitors?: number;
  size_bytes?: number;
}

export interface Kept {
  enabled: boolean;
  retention_months: number;
  ip_days: number;
  returning_days: number;
  anonymize: boolean;
}

export const PERIODS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7 d" },
  { value: "30d", label: "30 d" },
  { value: "90d", label: "90 d" },
  { value: "12m", label: "12 mo" },
  { value: "24m", label: "24 mo" },
  { value: "dates", label: "Dates" },
];

const DATES = /^(\d{4}-\d\d-\d\d)\.\.(\d{4}-\d\d-\d\d)$/;

/** `30d` asks for a range, `2026-10-01..2026-10-31` for the days between. */
export function periodQuery(period: string): Record<string, string | number> {
  const dates = DATES.exec(period);
  return dates ? { from: dates[1], to: dates[2], top: 10 } : { range: period, top: 10 };
}
export const isDates = (period: string): boolean => DATES.test(period);

/** The days are UTC days, and so are the hours. */
export const at = (bucket: Bucket): number => Math.floor(Date.parse(bucket.t.length === 10 ? `${bucket.t}T00:00:00Z` : bucket.t) / 1000);
export const series = (report: Report, key: Exclude<keyof Bucket, "t">): Point[] => (report.timeline ?? []).map((bucket) => [at(bucket), bucket[key] ?? 0]);

export const KEPT: Kept = { enabled: false, retention_months: 24, ip_days: 30, returning_days: 90, anonymize: false };
export const MONTHS = [1, 3, 6, 12, 18, 24].map((n) => ({ value: String(n), label: n === 1 ? "1 month" : `${n} months` }));

export function daysProblem(text: string, least: number): string | null {
  const days = Number(text);
  return /^\d+$/.test(text.trim()) && days >= least && days <= 365 ? null : `A number of days from ${least} to 365.`;
}
