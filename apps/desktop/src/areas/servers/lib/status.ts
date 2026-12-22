/** What `/status`, `/monitor` and `/health` say, in one shape for the fleet and
 *  the overview, and what of it one should look at. */
import type { Tone } from "../ui/Status.vue";
import { count, flag, num, str } from "./format";

export interface ServerStatus {
  hostname: string;
  os: string;
  cipi: string;
  ip: string | null;
  ipv6: string | null;
  uptime: string;
  cpu: number | null;
  memory: { percent: number | null; usedMb: number | null; totalMb: number | null };
  disk: { percent: number | null; used: string; total: string };
  apps: number;
  services: { name: string; state: string }[];
  php: { version: string; pools: number; state: string }[];
}

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(rec) : []);

export function readStatus(raw: unknown): ServerStatus {
  const all = rec(raw);
  const system = rec(all.system);
  const resources = rec(all.resources);
  const memory = rec(resources.memory);
  const disk = rec(resources.disk);
  const ipv6 = str(system.ipv6);
  return {
    hostname: str(system.hostname),
    os: str(system.os),
    cipi: str(system.cipi),
    ip: str(system.ip) || null,
    ipv6: ipv6.includes(":") ? ipv6 : null,
    uptime: str(system.uptime).replace(/^up\s+/, ""),
    cpu: num(rec(resources.cpu).usage_percent),
    memory: { percent: num(memory.usage_percent), usedMb: num(memory.used_mb), totalMb: num(memory.total_mb) },
    disk: { percent: num(disk.usage_percent), used: str(disk.used), total: str(disk.total) },
    apps: num(all.apps) ?? 0,
    services: Object.entries(rec(all.services)).map(([name, state]) => ({ name, state: str(state) || "unknown" })),
    php: list(all.php).map((p) => ({ version: str(p.version), pools: num(p.pools) ?? 0, state: str(p.status) })),
  };
}

/** `running` → ok; what is not installed is nobody's problem. */
export function serviceTone(state: string): Tone {
  if (["running", "active", "ok", "available", "healthy"].includes(state)) return "ok";
  if (["not_installed", "not installed", "disabled", "unknown", ""].includes(state)) return "idle";
  return ["starting", "restarting", "activating", "reloading"].includes(state) ? "warn" : "bad";
}

export interface MonitorCheck {
  name: string;
  label: string;
  tone: Tone;
  /** "OK", "Warning", "Critical", "Off", "Not run yet". */
  word: string;
  enabled: boolean;
  thresholds: string;
  lastAlert: unknown;
}

const CHECKS: Record<string, string> = {
  disk: "Disk space",
  app_disk: "Disk space of the apps",
  ssl: "Certificates",
  services: "Services",
  workers: "Queue workers",
  http_5xx: "Errors of the apps (5xx)",
  fs: "File system",
  load: "Load",
  memory: "Memory",
  swap: "Swap",
  backup: "Backups",
};
/** What each limit of a check means. */
const LIMITS: Record<string, (n: string) => string> = {
  warn: (n) => `warns at ${n}%`,
  crit: (n) => `critical at ${n}%`,
  minutes: (n) => `every ${n} min`,
  days: (n) => `${n} days before they expire`,
  count: (n) => `${n} errors`,
  ratio: (n) => `${n}% of the requests`,
  factor: (n) => `${n} times the cores`,
  runs: (n) => `${n} checks in a row`,
};

/** `app_disk` → "Disk space of the apps"; one the app does not know keeps its name, readable. */
export function checkLabel(name: string): string {
  if (CHECKS[name]) return CHECKS[name];
  const words = name.replace(/[_-]+/g, " ").trim();
  return words ? words[0]?.toUpperCase() + words.slice(1) : name;
}

export function readChecks(raw: unknown): { reminder: number | null; checks: MonitorCheck[] } {
  const all = rec(raw);
  const checks = list(all.checks).map((c): MonitorCheck => {
    const config = rec(c.config);
    const enabled = config.enabled === undefined || flag(config.enabled);
    const state = str(c.state).toLowerCase();
    const [tone, word]: [Tone, string] = !enabled
      ? ["idle", "Off"]
      : state === "ok"
        ? ["ok", "OK"]
        : state === "warn"
          ? ["warn", "Warning"]
          : state === "crit" || state === "fail"
            ? ["bad", "Critical"]
            : ["idle", "Not run yet"];
    const thresholds = Object.entries(config)
      .filter(([key, value]) => key !== "enabled" && value !== null && value !== "" && typeof value !== "object")
      .map(([key, value]) => LIMITS[key]?.(String(value)) ?? `${key.replace(/_/g, " ")} ${String(value)}`)
      .join(", ");
    return { name: str(c.check), label: checkLabel(str(c.check)), tone, word, enabled, thresholds, lastAlert: c.last_alert };
  });
  return { reminder: num(all.reminder_minutes), checks };
}

export interface HealthCheck {
  app: string;
  url: string;
  expect: number;
  tone: Tone;
  word: string;
  failures: number;
}

export function readHealth(raw: unknown): HealthCheck[] {
  return list(raw).map((h) => {
    const state = str(h.state).toLowerCase();
    const failures = num(h.failcount) ?? 0;
    const [tone, word]: [Tone, string] =
      state === "ok" ? (failures > 0 ? ["warn", "Answered, after a failure"] : ["ok", "Answers"]) : state === "fail" ? ["bad", "Fails"] : failures > 0 ? ["warn", "Failing"] : ["idle", "Not run yet"];
    return { app: str(h.app), url: str(h.url), expect: num(h.expect) ?? 200, tone, word, failures };
  });
}

/** One thing to look at, and the page of the server that shows it. */
export interface Problem {
  tone: "warn" | "bad";
  text: string;
  /** Under `/servers/<id>/`. */
  page: string;
}

export function problemsOf(status: ServerStatus | null, checks: readonly MonitorCheck[] = [], health: readonly HealthCheck[] = []): Problem[] {
  const found: Problem[] = [];
  for (const s of status?.services ?? []) if (serviceTone(s.state) === "bad") found.push({ tone: "bad", text: `${s.name} is ${s.state.replace(/_/g, " ")}`, page: "services" });
  for (const h of health) if (h.tone === "bad") found.push({ tone: "bad", text: `${h.app} fails its health check${h.failures > 1 ? ` (${count(h.failures, "time")} in a row)` : ""}`, page: "monitoring?tab=checks" });
  for (const c of checks) {
    if (c.tone !== "bad" && c.tone !== "warn") continue;
    found.push({ tone: c.tone, text: `${c.label}: ${c.word.toLowerCase()}`, page: c.name.includes("disk") ? "monitoring?tab=disk" : "monitoring?tab=checks" });
  }
  const seen = new Set(checks.filter((c) => c.tone === "bad" || c.tone === "warn").map((c) => c.name));
  const full = (what: string, percent: number | null, warn: number, bad: number, page: string): void => {
    if (percent === null || percent < warn) return;
    found.push({ tone: percent >= bad ? "bad" : "warn", text: `${what} ${Math.round(percent)}% full`, page });
  };
  if (!seen.has("disk")) full("Disk", status?.disk.percent ?? null, 80, 90, "monitoring?tab=disk");
  if (!seen.has("memory")) full("Memory", status?.memory.percent ?? null, 90, 97, "monitoring");
  return found.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1));
}

/** Compares versions number by number: positive when `a` is newer. */
export function newer(a: string, b: string): number {
  const parts = (v: string): number[] => (v.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export const newestOf = (versions: readonly string[]): string => versions.reduce((best, v) => (v && newer(v, best) > 0 ? v : best), "");
