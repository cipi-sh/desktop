import type { Tone } from "../ui/Status.vue";
import { ago, count, moment } from "./format";

export type Scope = "all" | "files" | "db" | "storage";
export interface Destination {
  name: string;
  type: "local" | "s3" | "sftp";
  path?: string;
  bucket?: string;
  region?: string;
  endpoint?: string;
  host?: string;
  port?: number;
  user?: string;
  profiles?: string[];
}
export interface Database {
  engine: string;
  name: string;
}
export interface Profile {
  name: string;
  enabled?: boolean;
  scope: Scope;
  apps?: string[];
  databases?: string[];
  exclude_databases?: string[];
  exclude_tables?: string[];
  exclude_paths?: string[];
  /** Only a Cipi that can keep the buckets of its storage says it. */
  buckets?: string[];
  cron?: string;
  interval_seconds?: number;
  destinations?: string[];
  retention?: { keep?: number; days?: number; weeks?: number };
  encrypt?: boolean;
  running?: boolean;
  overdue?: boolean;
  last?: { status?: string; detail?: string; epoch?: number } | null;
  covers?: { apps?: string[]; databases?: Database[] };
}
export interface Backups {
  configured: boolean;
  config_file?: string;
  local_dir?: string;
  encryption_key?: boolean;
  destinations?: Destination[];
  profiles?: Profile[];
  apps?: string[];
  databases?: Database[];
  uncovered?: { apps?: string[]; databases?: Database[] };
}

export function profileState(p: Profile): { tone: Tone; word: string; busy?: boolean } {
  if (p.running) return { tone: "ok", word: "Running", busy: true };
  if (!p.enabled) return { tone: "idle", word: "Off" };
  if (p.overdue) return { tone: "warn", word: "Overdue" };
  if (p.last?.status === "error") return { tone: "bad", word: "Failed" };
  return p.last?.status === "ok" ? { tone: "ok", word: "Fine" } : { tone: "idle", word: "No run yet" };
}

export function takesOf(p: Profile): string {
  const some = (list: string[] | undefined, all: string): string => (!list?.length || list.includes("*") ? `every ${all}` : list.join(", "));
  const files = `files of ${some(p.apps, "app")}`;
  const named = (list: string[] | undefined, one: string): string => (!list?.length || list.includes("*") ? "" : list.length === 1 ? `the ${one} ` : `the ${one}s `) + some(list, one);
  const dbs = named(p.databases, "database");
  const buckets = p.buckets?.length ? named(p.buckets, "bucket") : "";
  const parts = { all: [files, dbs, buckets], files: [files], db: [dbs], storage: [buckets || "every bucket"] }[p.scope] ?? [files, dbs];
  const text = parts.filter(Boolean).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** What it leaves out, or nothing. */
export function leavesOut(p: Profile): string {
  const out = [...(p.exclude_paths ?? []), ...(p.exclude_databases ?? []), ...(p.exclude_tables ?? [])];
  return out.length ? `Without ${out.join(", ")}` : "";
}

export function scheduleOf(p: Profile): string {
  const s = p.interval_seconds ?? 0;
  const at = /^(\d{1,2}) (\d{1,2}) /.exec(p.cron ?? "");
  const time = at ? ` at ${at[2]?.padStart(2, "0")}:${at[1]?.padStart(2, "0")}` : "";
  if (s <= 0) return p.cron ?? "-";
  if (s < 3600) return `Every ${Math.max(1, Math.floor(s / 60))} minutes`;
  if (s < 86_400) return s === 3600 ? "Every hour" : `Every ${Math.floor(s / 3600)} hours`;
  if (s === 86_400) return `Every day${time}`;
  return s % 86_400 === 0 ? `Every ${s / 86_400} days${time}` : (p.cron ?? "-");
}
export function keepsOf(p: Profile): string {
  const { keep = 0, days = 0, weeks = 0 } = p.retention ?? {};
  const parts = [keep ? `last ${count(keep, "run")}` : "", days ? count(days, "day") : "", weeks ? count(weeks, "week") : ""].filter(Boolean);
  return parts.length ? parts.join(", ").replace(/^l/, "L") : "Everything";
}

/** The choices of the form, and the expression each one is on the server. */
export const EVERY = [
  { value: "15m", label: "Every 15 minutes", cron: ["*/15 * * * *"] },
  { value: "30m", label: "Every 30 minutes", cron: ["*/30 * * * *"] },
  { value: "1h", label: "Every hour", cron: ["0 * * * *", "0 */1 * * *"] },
  { value: "6h", label: "Every 6 hours", cron: ["0 */6 * * *"] },
  { value: "12h", label: "Every 12 hours", cron: ["0 */12 * * *"] },
  { value: "1d", label: "Every day at 02:00", cron: ["0 2 * * *"] },
  { value: "7d", label: "Every 7 days at 02:00", cron: ["0 2 */7 * *"] },
];
const everyOf = (cron: string | undefined): string | null => EVERY.find((e) => e.cron.includes((cron ?? "").trim()))?.value ?? null;

export interface ProfileForm {
  name: string;
  scope: Scope;
  apps: string[];
  databases: string[];
  buckets: string[];
  excludePaths: string[];
  excludeDatabases: string[];
  excludeTables: string[];
  every: string;
  cron: string;
  destinations: string[];
  keep: string;
  days: string;
  weeks: string;
  encrypt: boolean;
}
export function formOf(p: Profile | null, destinations: Destination[]): ProfileForm {
  const every = p ? everyOf(p.cron) : "1d";
  return {
    name: p?.name ?? "",
    scope: p?.scope ?? "all",
    apps: p?.apps?.length ? p.apps : ["*"],
    databases: p?.databases?.length ? p.databases : ["*"],
    buckets: p?.buckets ?? [],
    excludePaths: p?.exclude_paths ?? [],
    excludeDatabases: p?.exclude_databases ?? [],
    excludeTables: p?.exclude_tables ?? [],
    every: every ?? "cron",
    cron: p?.cron ?? "0 2 * * *",
    destinations: p?.destinations ?? destinations.map((d) => d.name),
    keep: String(p?.retention?.keep ?? 0),
    days: String(p?.retention?.days ?? (p ? 0 : 28)),
    weeks: String(p?.retention?.weeks ?? 0),
    encrypt: p?.encrypt ?? false,
  };
}

const GLOB = /^[A-Za-z0-9_.*?[\]-]{1,128}$/;
export const BACKUP_RULES = {
  name: (v: string): string | null => (/^[a-z][a-z0-9-]{1,31}$/.test(v) ? null : "Lowercase letters, digits and dashes, from 2 to 32, starting with a letter"),
  glob: (v: string): string | null => (GLOB.test(v) ? null : `${v} is not a name or a pattern such as shop or tenant_*`),
  bucket: (v: string): string | null => (/^[a-z0-9.*-]{1,63}$/.test(v) ? null : `${v} is not the name of a bucket, or a pattern`),
  path: (v: string): string | null =>
    /^(?:[a-z0-9*?-]+:)?(?!\/)[A-Za-z0-9._*?/@+ [\]-]{1,255}$/.test(v) && !v.split(/[:/]/).includes("..") && !/^(?:[a-z0-9*?-]+:)?[*.]?$/.test(v) ? null : `${v} is not a path inside the app, such as storage/app/uploads`,
  cron: (v: string): string | null => (/^[0-9*/,-]+( [0-9*/,-]+){4}$/.test(v.trim()) ? null : "Five fields of digits and * / , - such as 0 2 * * *"),
} as const;
const whole = (v: string): number => (/^\d+$/.test(v.trim()) ? Number(v) : 0);

/** Why the profile cannot be saved yet, or null. */
export function formProblem(f: ProfileForm, taken: string[]): string | null {
  if (BACKUP_RULES.name(f.name)) return f.name ? (BACKUP_RULES.name(f.name) ?? "") : "Give it a name";
  if (taken.includes(f.name)) return "There is a profile with this name already";
  if (f.scope !== "db" && f.scope !== "storage" && !f.apps.length) return "Say which apps: * is every one";
  if (f.scope !== "files" && f.scope !== "storage" && !f.databases.length) return "Say which databases: * is every one";
  if (f.scope === "storage" && !f.buckets.length) return "Say which buckets: * is every one";
  if (f.every === "cron" && BACKUP_RULES.cron(f.cron)) return BACKUP_RULES.cron(f.cron);
  if (!f.destinations.length) return "Choose where it goes";
  return whole(f.keep) + whole(f.days) + whole(f.weeks) === 0 ? "Say how long it is kept: a profile that keeps everything grows without end" : null;
}
/** Only what the scope takes is sent, and an emptied list only when the server
 *  had one: an older Cipi does not know every field. */
export function profileBody(f: ProfileForm, was: Profile | null): Record<string, unknown> {
  const files = f.scope === "all" || f.scope === "files";
  const dbs = f.scope === "all" || f.scope === "db";
  const buckets = f.scope === "all" || f.scope === "storage" ? f.buckets : [];
  return {
    ...(was ? {} : { name: f.name }),
    scope: f.scope,
    ...(files ? { apps: f.apps } : {}),
    ...(files && (f.excludePaths.length || was?.exclude_paths?.length) ? { exclude_paths: f.excludePaths } : {}),
    ...(dbs ? { databases: f.databases } : {}),
    exclude_databases: dbs ? f.excludeDatabases : [],
    exclude_tables: dbs ? f.excludeTables : [],
    ...(buckets.length || was?.buckets?.length ? { buckets } : {}),
    ...(f.every === "cron" ? { cron: f.cron.trim() } : { every: f.every }),
    destinations: f.destinations,
    keep: whole(f.keep),
    keep_days: whole(f.days),
    keep_weeks: whole(f.weeks),
    encrypt: f.encrypt,
  };
}

export const whereIs = (d: Destination): string => {
  if (d.type === "local") return d.path ?? "";
  if (d.type === "sftp") return `${d.user ?? ""}@${d.host ?? ""}${d.port && d.port !== 22 ? `:${d.port}` : ""}${d.path ? `, ${d.path}` : ""}`;
  return `${d.bucket ?? ""}${d.endpoint ? ` at ${d.endpoint.replace(/^https?:\/\//, "")}` : ` in ${d.region ?? "AWS"}`}`;
};
export const typeOf = (d: Destination): string => ({ local: "This server", s3: "S3 bucket", sftp: "SFTP server" })[d.type] ?? d.type;

export interface Covered {
  key: string;
  name: string;
  kind: string;
  app: boolean;
  /** The profiles that take it, the ones that are off last. */
  by: { name: string; on: boolean }[];
  bare: boolean;
}
const ENGINES: Record<string, string> = { mariadb: "MariaDB", mysql: "MySQL", pgsql: "PostgreSQL", postgresql: "PostgreSQL", mongodb: "MongoDB" };
/** Every app and database, and who keeps a copy of it. Those nobody keeps first. */
export function coverage(b: Backups): Covered[] {
  const profiles = b.profiles ?? [];
  const by = (takes: (p: Profile) => boolean): Covered["by"] => profiles.filter(takes).map((p) => ({ name: p.name, on: p.enabled === true })).sort((a, c) => Number(c.on) - Number(a.on));
  const same = (a: Database, d: Database): boolean => a.engine === d.engine && a.name === d.name;
  const rows = [
    ...(b.apps ?? []).map((app) => ({ key: `app/${app}`, name: app, kind: "Files", app: true, by: by((p) => p.covers?.apps?.includes(app) === true), bare: b.uncovered?.apps?.includes(app) === true })),
    ...(b.databases ?? []).map((d) => ({ key: `${d.engine}/${d.name}`, name: d.name, kind: ENGINES[d.engine] ?? d.engine, app: false, by: by((p) => p.covers?.databases?.some((x) => same(x, d)) === true), bare: b.uncovered?.databases?.some((x) => same(x, d)) === true })),
  ];
  return rows.sort((a, c) => Number(c.bare) - Number(a.bare));
}

/** `2026-11-27_020000` is a date. */
export function runDate(run: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})/.exec(run);
  return m ? `${moment(`${m[1]}T${m[2]}:${m[3]}:${m[4]}`)}` : run;
}
export const lastRun = (p: Profile): string => (p.last?.epoch ? ago(p.last.epoch) : "Never");

export const S3_PROVIDERS = [
  { value: "aws", label: "AWS S3", endpoint: "", region: "eu-central-1", host: "amazonaws.com", hint: "No endpoint is needed. The region is the one of the bucket." },
  { value: "hetzner", label: "Hetzner Object Storage", endpoint: "https://fsn1.your-objectstorage.com", region: "fsn1", host: "your-objectstorage.com", hint: "fsn1, nbg1 or hel1: where the bucket is, in the endpoint and as the region." },
  { value: "r2", label: "Cloudflare R2", endpoint: "https://ACCOUNT-ID.r2.cloudflarestorage.com", region: "auto", host: "r2.cloudflarestorage.com", hint: "Put your account ID in the endpoint. The region is auto." },
  { value: "spaces", label: "DigitalOcean Spaces", endpoint: "https://fra1.digitaloceanspaces.com", region: "fra1", host: "digitaloceanspaces.com", hint: "The region of the Space, in the endpoint and as the region." },
  { value: "b2", label: "Backblaze B2", endpoint: "https://s3.eu-central-003.backblazeb2.com", region: "eu-central-003", host: "backblazeb2.com", hint: "The endpoint is on the page of the bucket. Use an application key." },
  { value: "scaleway", label: "Scaleway", endpoint: "https://s3.fr-par.scw.cloud", region: "fr-par", host: "scw.cloud", hint: "fr-par, nl-ams or pl-waw." },
  { value: "other", label: "Another S3-compatible service", endpoint: "", region: "eu-central-1", host: "", hint: "MinIO, Wasabi and others: the address of the service." },
];
export function providerOf(endpoint: string | undefined): string {
  if (!endpoint) return "aws";
  return S3_PROVIDERS.find((p) => p.host && endpoint.includes(p.host))?.value ?? "other";
}

const printable = (v: string): boolean => /^[\x21\x23-\x26\x28-\x5b\x5d-\x7e]{1,256}$/.test(v);
export const DESTINATION_RULES = {
  bucket: (v: string): string | null => (/^[a-z0-9][a-z0-9._-]{1,62}$/.test(v) ? null : "Lowercase letters, digits, dots and dashes, up to 63"),
  region: (v: string): string | null => (/^[A-Za-z0-9-]{1,64}$/.test(v) ? null : "Letters, digits and dashes, such as eu-central-1"),
  endpoint: (v: string): string | null => (v.includes("ACCOUNT-ID") ? "Put your account ID in it" : /^https?:\/\/[A-Za-z0-9.:/_-]{1,255}$/.test(v) ? null : "An https address"),
  credential: (v: string): string | null => (printable(v) ? null : "No spaces and no quotes"),
  host: (v: string): string | null => (/^[A-Za-z0-9]([A-Za-z0-9.:-]{0,252}[A-Za-z0-9])?$/.test(v) ? null : "An address or a host name"),
  user: (v: string): string | null => (/^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/.test(v) ? null : "Letters, digits, dots and dashes"),
  path: (v: string): string | null => (/^\/?[A-Za-z0-9._/-]{0,255}$/.test(v) && !v.includes("..") ? null : "A folder: letters, digits, dots, dashes and slashes"),
} as const;

export const isStorageBox = (d: { host?: string }): boolean => (d.host ?? "").endsWith(".your-storagebox.de");
/** What makes the other side accept the key Cipi made. */
export function installKey(d: Destination, key: string): string {
  if (isStorageBox(d)) return `ssh-copy-id -p ${d.port ?? 23} -s -f -i cipi-backup-${d.name}.pub ${d.user ?? ""}@${d.host ?? ""}`;
  return `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${key.replace(/'/g, "")}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;
}
/** A free name to start from. */
export function freeName(type: "s3" | "sftp", taken: string[]): string {
  return (type === "sftp" ? ["sftp", "box", "backup-box"] : ["s3", "offsite", "bucket"]).find((n) => !taken.includes(n)) ?? "";
}
