import type { Tone } from "../../../../ui/Status.vue";

export type Severity = "critical" | "high" | "medium" | "low";
export interface Settings {
  profile: string;
  schedule: string;
  at: string;
  day: string;
  notify: string;
  min_severity: string;
  errors: string;
}
export interface Scanner extends Partial<Settings> {
  enabled?: boolean;
  /** In the server's own time, as text. */
  next?: string | null;
  last?: { id: string; at: string; profile: string; grade: string; score: number } | null;
  counts?: Partial<Record<Severity, number>>;
  open?: number;
  errors_open?: number;
  by_status?: Record<string, number>;
}
export interface Issue {
  code: string;
  status: string;
  severity: string;
  category: string;
  title: string;
  evidence?: string;
  remedy?: string;
  ref?: string;
  source?: string;
  first_seen: string;
  last_seen: string;
  seen: number;
  note?: string;
  count?: number;
}
export interface Issues {
  issues?: Issue[];
  by_status?: Record<string, number>;
}
export interface ReportLine {
  id: string;
  finished_at: string;
  duration_s: number;
  profile: string;
  trigger: string;
  score: number;
  grade: string;
  summary?: Record<string, number>;
}
export interface CheckResult {
  key: string;
  status: string;
  severity: string;
  title: string;
  evidence?: string;
  remedy?: string;
  issue?: string;
}
export interface Report extends ReportLine {
  app: string;
  domain: string;
  checks?: CheckResult[];
  engines?: { id: string; label: string; ran: boolean; findings: number; seconds: number; note?: string }[];
  disclaimer?: string;
}

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
export const severityTone = (severity: string): Tone => (severity === "critical" || severity === "high" ? "bad" : severity === "medium" ? "warn" : "idle");
export const gradeTone = (grade: string | undefined): Tone | undefined => (grade && "EF".includes(grade) ? "bad" : grade && "CD".includes(grade) ? "warn" : undefined);
export const sentence = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1).replace(/_/g, " ");

export const STATUSES: Record<string, { tone: Tone; word: string }> = {
  open: { tone: "bad", word: "Open" },
  ack: { tone: "warn", word: "Accepted for now" },
  fixed: { tone: "ok", word: "Fixed" },
  false_positive: { tone: "idle", word: "Not an issue" },
};

export const DEPTHS = [
  { value: "quick", label: "Quick, Cipi's own checks" },
  { value: "standard", label: "Standard, with the engines" },
  { value: "deep", label: "Deep, every engine, slower" },
];
export const SCHEDULES = [
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "off", label: "Only when I start it" },
];
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((label) => ({ value: label.slice(0, 3).toLowerCase(), label }));
export const NOTIFY = [
  { value: "issues", label: "When something new is found" },
  { value: "always", label: "After every scan" },
  { value: "off", label: "Never" },
];

export const settingsOf = (live: Scanner): Settings => ({
  profile: live.profile ?? "standard",
  schedule: live.schedule ?? "weekly",
  at: live.at ?? "03:30",
  day: live.day ?? "mon",
  notify: live.notify ?? "issues",
  min_severity: live.min_severity ?? "low",
  errors: live.errors ?? "off",
});

/** Only what counts for the schedule that was chosen: a day for a week, an hour for any. */
export function toSend(settings: Settings): Partial<Settings> {
  const { day, at, ...rest } = settings;
  return { ...rest, ...(settings.schedule === "off" ? {} : { at }), ...(settings.schedule === "weekly" ? { day } : {}) };
}
export const timeProblem = (at: string): string | null => (/^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? null : "A time such as 03:30.");

export function whenItScans(live: Scanner): string {
  const { schedule, day, at } = settingsOf(live);
  if (schedule === "off") return "Scans only when you start it";
  const every = schedule === "weekly" ? `every ${DAYS.find((d) => d.value === day)?.label ?? "week"}` : schedule === "daily" ? "every day" : "every month";
  return `Scans ${every} at ${at}`;
}
