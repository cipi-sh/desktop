import type { Tone } from "../../../../ui/Status.vue";

export interface Mail {
  domain?: string;
  attached?: boolean;
  verified?: boolean;
  dkim_status?: string;
  records?: { type?: string; name?: string; value?: string }[];
  sandbox?: boolean;
  max_24h?: number | null;
}
export interface Storage {
  bucket?: string;
  public?: string[];
  attached?: boolean;
}
interface Instance {
  instance?: string;
  attached?: boolean;
  /** The instance was still being made when the job ended. */
  pending?: boolean;
  shared?: boolean;
  class?: string;
  status?: string;
  engine?: string;
  version?: string;
  user?: string;
}
export interface Database extends Instance {
  name?: string;
  since?: string | null;
  copied?: boolean;
  endpoint?: string;
  port?: number;
}
export interface Cache extends Instance {
  prefix?: string;
  sessions?: boolean;
}
export interface Queue {
  queue: string;
  name?: string;
  waiting?: number | null;
  in_flight?: number | null;
}
export interface Queues {
  names?: string[];
  attached?: boolean;
  queues?: Queue[];
}
export interface AppAws {
  target?: string;
  region?: string;
  user?: string | null;
  key_id?: string | null;
  mail?: Mail | null;
  storage?: Storage | null;
  /** Missing, not null, on a server that does not know RDS, ElastiCache and SQS yet. */
  database?: Database | null;
  cache?: Cache | null;
  queues?: Queues | null;
}

export type State = "on" | "pending" | "kept" | "off";
export const STATES: Record<State, { tone: Tone; word: string }> = {
  on: { tone: "ok", word: "On" },
  pending: { tone: "warn", word: "Waiting for the instance" },
  kept: { tone: "idle", word: "Off, kept at AWS" },
  off: { tone: "idle", word: "Off" },
};
export const stateOf = (service: { attached?: boolean; pending?: boolean } | null | undefined): State => (!service ? "off" : service.attached ? "on" : service.pending ? "pending" : "kept");

export const TARGETS: Record<string, string> = { laravel: "Laravel, in its .env", symfony: "Symfony, in its .env", "wp-dotenv": "WordPress, in its .env", "wp-config": "WordPress, in wp-config.php" };
const ENGINES: Record<string, string> = { mariadb: "MariaDB", mysql: "MySQL", postgres: "PostgreSQL", pgsql: "PostgreSQL", postgresql: "PostgreSQL", valkey: "Valkey", redis: "Redis" };
export const engineLabel = (engine: string | undefined, version: string | undefined): string => [engine ? (ENGINES[engine] ?? engine) : "", version ?? ""].filter(Boolean).join(" ");

export const domainProblem = (domain: string): string | null => (/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? null : "A domain such as example.com.");
export const prefixProblem = (prefix: string): string | null =>
  /^[a-z0-9][a-z0-9._/-]{0,126}\/$/.test(prefix) && !prefix.includes("..") && !prefix.includes("//") ? null : `${prefix} is not a folder of the bucket. Write it in lower case and end it with /, such as media/.`;
export const queueProblem = (queue: string): string | null => (/^[a-z0-9][a-z0-9_-]{0,35}$/.test(queue) ? null : `${queue} is not a queue name. Use lower case letters, digits, - and _.`);

export function folderProblem(folder: string, target: string | undefined): string | null {
  if (!folder) return target === "wp-config" ? null : "The folder to copy, inside the app's shared folder.";
  return /^[A-Za-z0-9._-][A-Za-z0-9._/-]{0,254}$/.test(folder) && !folder.includes("..") ? null : "A folder inside the app's shared folder, without \"..\".";
}

export interface DatabaseForm {
  dedicated: boolean;
  class: string;
  storage: string;
  copy: "copy" | "replace" | "none";
  force: boolean;
}
export const databaseForm = (): DatabaseForm => ({ dedicated: false, class: "db.t4g.micro", storage: "20", copy: "copy", force: false });
/** An app that already has an instance keeps it, so its kind and size are only asked, and sent, the first time. */
export function databaseProblems(form: DatabaseForm, given: boolean): Partial<Record<"class" | "storage", string>> {
  if (given) return {};
  const storage = Number(form.storage);
  return {
    ...(/^db\.[a-z0-9]+\.[a-z0-9]+$/.test(form.class) && form.class.length <= 40 ? {} : { class: "A class of RDS, such as db.t4g.micro." }),
    ...(/^\d{1,4}$/.test(form.storage) && storage >= 20 && storage <= 6000 ? {} : { storage: "From 20 to 6000 GB." }),
  };
}
export function databaseBody(form: DatabaseForm, given: boolean, target: string | undefined): Record<string, unknown> {
  return {
    ...(given ? {} : { dedicated: form.dedicated, class: form.class, storage: Number(form.storage) }),
    copy: form.copy !== "none",
    ...(form.copy === "replace" ? { replace: true } : {}),
    ...(form.force && form.copy !== "none" && target !== "laravel" ? { force: true } : {}),
  };
}

export interface CacheForm {
  dedicated: boolean;
  class: string;
  sessions: boolean;
}
export const cacheForm = (cache: Cache | null | undefined): CacheForm => ({ dedicated: false, class: "cache.t4g.micro", sessions: !!cache?.sessions });
export const nodeProblem = (type: string): string | null => (/^cache\.[a-z0-9]+\.[a-z0-9]+$/.test(type) && type.length <= 40 ? null : "A node type of ElastiCache, such as cache.t4g.micro.");
export const cacheBody = (form: CacheForm, given: boolean, target: string | undefined): Record<string, unknown> => ({
  ...(given ? {} : { dedicated: form.dedicated, class: form.class }),
  ...(target === "laravel" ? { sessions: form.sessions } : {}),
});
