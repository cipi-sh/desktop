/** What waits to be done in a site, and what was not: the jobs of Laravel, the
 *  messages of Symfony, the actions of WordPress. Each keeps them in tables of
 *  its own, or in Redis, and they are read from there: a site needs no package
 *  for it, and its code does not run. */
import { look, sourcesOf, type Source } from "@/areas/site/database/sources";
import { textOf } from "@/areas/site/setup/useSetup";
import { wpFolder, type Facts } from "@/areas/site/setup/plan";
import { parse } from "@/areas/servers/views/apps/env/text";
import { dbCloseLane, dbRun, redisConsole, redisScan, type Cell, type Outcome } from "@/areas/vault/db/api";
import { localId } from "@/areas/vault/db/engines";
import type { ServiceStatus, SiteEntry } from "@/ipc/types";

import type { App, Taken } from "../api";

/** One queue. */
export interface Line {
  name: string;
  waiting: number;
  running: number;
  /** Not before its time. */
  later: number;
  /** Since when the first of them waits, in milliseconds. */
  oldest: number | null;
}
/** One that was not done. */
export interface Failed {
  id: string;
  queue: string;
  what: string;
  why: string;
  /** All it says, with how it got there. */
  text: string;
  at: number | null;
}
export interface Batch {
  id: string;
  name: string;
  total: number;
  pending: number;
  failed: number;
  state: "running" | "done" | "cancelled";
  at: number | null;
}
export interface Queue {
  site: string;
  app: App;
  /** Where it keeps them. */
  store: string;
  lines: Line[];
  failed: Failed[];
  /** How many failed in all: the list stops at a hundred. */
  failures: number;
  batches: Batch[];
  /** What there is to know instead of a queue. */
  note: string;
  /** What is in the way of reading it. */
  problem: string;
  /** A command that puts it right. */
  fix?: { label: string; command: string };
  /** The service to start. */
  stopped?: ServiceStatus;
}

export const HAS_QUEUE: readonly App[] = ["laravel", "symfony", "wordpress"];
const MOST = 100;

const textIn = (cell: Cell | undefined): string => (cell == null ? "" : typeof cell === "string" ? cell : "text" in cell ? cell.text : "");
const numberIn = (cell: Cell | undefined): number => Number(textIn(cell)) || 0;
/** Without a zone it is of Greenwich, as the frameworks keep it. */
export function momentOf(text: string): number | null {
  if (!text || text.startsWith("0000")) return null;
  const at = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text.replace(" ", "T") : `${text.replace(" ", "T")}Z`);
  return Number.isNaN(at) ? null : at;
}

/** The rows of a result, by the names of its columns. */
export function rowsOf(outcome: Outcome | undefined): Record<string, Cell>[] {
  const set = outcome?.sets[0];
  if (!set) return [];
  const names = set.columns.map((c) => c.name.toLowerCase());
  return set.rows.map((row) => Object.fromEntries(names.map((n, i) => [n, row[i] ?? null])));
}

/** The database client gives a thousand characters of each value, so what is
 *  longer comes in pieces. */
const PIECE = 1000;
const PIECES = [0, 1, 2, 3];
const whole = (r: Record<string, Cell>, name: string): string => PIECES.map((i) => textIn(r[`${name}${i || ""}`])).join("");

const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;
const table = (name: string): string => name.replace(/[^\w$.]/g, "");

// ── Laravel ──
export function laravelSql(prefix: string, jobs: string, now: number): string[] {
  const of = (name: string): string => table(prefix + name);
  const s = Math.floor(now / 1000);
  return [
    `select queue, sum(case when reserved_at is null and available_at <= ${s} then 1 else 0 end) as waiting, sum(case when reserved_at is not null then 1 else 0 end) as running, sum(case when reserved_at is null and available_at > ${s} then 1 else 0 end) as later, min(case when reserved_at is null and available_at <= ${s} then available_at end) as oldest from ${of(jobs)} group by queue order by queue`,
    `select count(*) as failures from ${of("failed_jobs")}`,
    `select *, ${PIECES.slice(1).map((i) => `substr(exception, ${i * PIECE + 1}, ${PIECE}) as exception${i}`).join(", ")} from ${of("failed_jobs")} order by id desc limit ${MOST}`,
    `select id, name, total_jobs, pending_jobs, failed_jobs, cancelled_at, created_at, finished_at from ${of("job_batches")} order by created_at desc limit 20`,
  ];
}

/** The name a job goes by, even when its payload was cut. */
export function jobOf(payload: string): string {
  const name = /"displayName":"((?:[^"\\]|\\.)*)"/.exec(payload)?.[1] ?? "";
  return name.replace(/\\\\/g, "\\");
}

/** `RuntimeException: The bank said no in /srv/…:17`, without where. */
export const whyOf = (exception: string): string => (exception.split("\n")[0] ?? "").replace(/ in \/\S+:\d+$/, "").trim();

export const laravelLines = (o: Outcome | undefined): Line[] =>
  rowsOf(o).map((r) => ({ name: textIn(r["queue"]), waiting: numberIn(r["waiting"]), running: numberIn(r["running"]), later: numberIn(r["later"]), oldest: r["oldest"] == null ? null : numberIn(r["oldest"]) * 1000 }));

export const laravelFailed = (o: Outcome | undefined): Failed[] =>
  rowsOf(o).map((r) => {
    const text = whole(r, "exception");
    return { id: textIn(r["uuid"]) || textIn(r["id"]), queue: textIn(r["queue"]), what: jobOf(textIn(r["payload"])) || "A job", why: whyOf(text), text, at: momentOf(textIn(r["failed_at"])) };
  });

export const laravelBatches = (o: Outcome | undefined): Batch[] =>
  rowsOf(o).map((r) => ({
    id: textIn(r["id"]),
    name: textIn(r["name"]) || textIn(r["id"]),
    total: numberIn(r["total_jobs"]),
    pending: numberIn(r["pending_jobs"]),
    failed: numberIn(r["failed_jobs"]),
    state: r["cancelled_at"] != null ? "cancelled" : r["finished_at"] != null ? "done" : "running",
    at: r["created_at"] == null ? null : numberIn(r["created_at"]) * 1000,
  }));

// ── Symfony ──
export function symfonySql(name: string, now: number): string[] {
  const t = table(name);
  const at = quoted(new Date(now).toISOString().slice(0, 19).replace("T", " "));
  const from = (word: string, length: number, after = 0): string => `substr(body, position('${word}' in body) + ${after}, ${length})`;
  return [
    `select queue_name as queue, sum(case when delivered_at is null and available_at <= ${at} then 1 else 0 end) as waiting, sum(case when delivered_at is not null then 1 else 0 end) as running, sum(case when delivered_at is null and available_at > ${at} then 1 else 0 end) as later, min(case when delivered_at is null and available_at <= ${at} then available_at end) as oldest from ${t} group by queue_name order by queue_name`,
    `select id, ${from("exceptionClass", 400)} as thrown, ${from("exceptionMessage", PIECE)} as why, ${PIECES.map((i) => `${from("traceAsString", PIECE, i * PIECE)} as trace${i || ""}`).join(", ")}, substr(body, greatest(length(body) - 900, 1)) as tail, headers, created_at from ${t} where queue_name = 'failed' order by id desc limit ${MOST}`,
  ];
}
/** SQLite has other names for them. */
export const forSqlite = (sql: string): string => sql.replace("greatest(", "max(").replace(/position\(('\w+') in body\)/g, "instr(body, $1)");

/** PHP keeps a message as it has it in memory: its class and what was thrown
 *  are read from there by their names. */
export function messageOf(r: { thrown: string; why: string; trace: string; tail: string; headers: string }): { what: string; why: string; text: string } {
  const plain = (text: string): string => text.replace(/\\\\/g, "\\");
  const field = (name: string, from: string): string => {
    const found = new RegExp(`^${name}\\\\?";s:\\d+:\\\\?"((?:(?!\\\\?";)[\\s\\S])*)`).exec(from)?.[1] ?? "";
    return plain(found).replace(/\\(["'])/g, "$1");
  };
  const typed = /"type"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(r.headers)?.[1];
  const held = /Envelope\\?\0?0?message\\?";O:\d+:\\?"([^"]+?)\\?":/.exec(r.tail)?.[1];
  const thrown = field("exceptionClass", r.thrown);
  const why = field("exceptionMessage", r.why);
  return { what: plain(typed ?? held ?? "A message"), why: thrown ? `${thrown}: ${why}` : why, text: field("traceAsString", r.trace) };
}

export const symfonyFailed = (o: Outcome | undefined): Failed[] =>
  rowsOf(o).map((r) => {
    const { what, why, text } = messageOf({ thrown: textIn(r["thrown"]), why: textIn(r["why"]), trace: whole(r, "trace"), tail: textIn(r["tail"]), headers: textIn(r["headers"]) });
    return { id: textIn(r["id"]), queue: "failed", what, why, text: text ? `${why}\n${text}` : why, at: momentOf(textIn(r["created_at"])) };
  });

export const symfonyLines = (o: Outcome | undefined): Line[] =>
  rowsOf(o)
    .map((r) => ({ name: textIn(r["queue"]), waiting: numberIn(r["waiting"]), running: numberIn(r["running"]), later: numberIn(r["later"]), oldest: momentOf(textIn(r["oldest"])) }))
    .filter((l) => l.name !== "failed");

// ── WordPress ──
export function wordpressSql(prefix: string, now: number): string[] {
  const actions = table(`${prefix}actionscheduler_actions`);
  const logs = table(`${prefix}actionscheduler_logs`);
  const at = quoted(new Date(now).toISOString().slice(0, 19).replace("T", " "));
  return [
    `select g.slug as queue, sum(case when a.status = 'pending' and a.scheduled_date_gmt <= ${at} then 1 else 0 end) as waiting, sum(case when a.status = 'in-progress' then 1 else 0 end) as running, sum(case when a.status = 'pending' and a.scheduled_date_gmt > ${at} then 1 else 0 end) as later, min(case when a.status = 'pending' and a.scheduled_date_gmt <= ${at} then a.scheduled_date_gmt end) as oldest from ${actions} a left join ${table(`${prefix}actionscheduler_groups`)} g on g.group_id = a.group_id where a.status in ('pending', 'in-progress') group by g.slug order by g.slug`,
    `select count(*) as failures from ${actions} where status = 'failed'`,
    `select a.action_id as id, a.hook, a.last_attempt_gmt, (select l.message from ${logs} l where l.action_id = a.action_id order by l.log_id desc limit 1) as why from ${actions} a where a.status = 'failed' order by a.action_id desc limit ${MOST}`,
  ];
}

export const wordpressFailed = (o: Outcome | undefined): Failed[] =>
  rowsOf(o).map((r) => ({ id: textIn(r["id"]), queue: "", what: textIn(r["hook"]), why: textIn(r["why"]), text: textIn(r["why"]), at: momentOf(textIn(r["last_attempt_gmt"])) }));

// ── all of them ──
const NO_TABLE = /no such table|doesn't exist|does not exist|undefined table/i;
const LANE = "observe";

/** What the site says of its queue: where it is, under which names. */
interface Told {
  store: string;
  prefix: string;
  table: string;
  note: string;
}

export function told(app: App, files: Record<string, string | null>): Told {
  const env = new Map([".env", ".env.local"].flatMap((f) => parse(files[f] ?? "").entries.map((e) => [e.key, e.value] as const)));
  if (app === "symfony") {
    const dsn = env.get("MESSENGER_TRANSPORT_DSN") ?? "";
    const store = dsn.split("://")[0] ?? "";
    return { store, prefix: "", table: /[?&]table_name=([\w.]+)/.exec(dsn)?.[1] ?? "messenger_messages", note: store ? "" : "It has no messenger, or its settings do not say where the messages wait." };
  }
  if (app === "wordpress") {
    const prefix = /\$table_prefix\s*=\s*['"]([^'"]*)['"]/.exec(files["wp-config.php"] ?? "")?.[1];
    return { store: "database", prefix: prefix ?? env.get("DB_PREFIX") ?? "wp_", table: "", note: "" };
  }
  const store = env.get("QUEUE_CONNECTION") ?? env.get("QUEUE_DRIVER") ?? "database";
  return {
    store,
    prefix: store === "redis" ? (env.get("REDIS_PREFIX") ?? "") : (env.get("DB_PREFIX") ?? ""),
    table: env.get("DB_QUEUE_TABLE") ?? "jobs",
    note: store === "sync" ? "Its jobs are done at once, in the request that asks for them: QUEUE_CONNECTION is sync, and nothing waits." : "",
  };
}

const empty = (site: SiteEntry, app: App, store: string): Queue => ({ site: site.name, app, store, lines: [], failed: [], failures: 0, batches: [], note: "", problem: "" });

/** The lists of Laravel in Redis: one for what waits, and two with a time. */
async function inRedis(id: string, now: number): Promise<Line[]> {
  const names = new Map<string, string>();
  let cursor: string | null = "0";
  for (let turn = 0; cursor !== null && turn < 50; turn += 1) {
    const page: Awaited<ReturnType<typeof redisScan>> = await redisScan(id, 0, { cursor, pattern: "*queues:*", kind: "", count: 1000 });
    for (const key of page.keys) {
      const found = typeof key.name === "string" ? /^(.*queues:([^:]+))(?::(?:delayed|reserved|notify))?$/.exec(key.name) : null;
      if (found?.[1] && found[2]) names.set(found[1], found[2]);
    }
    cursor = page.cursor;
  }
  const count = async (line: string): Promise<number> => Number((await redisConsole(id, 0, line))[0]?.text) || 0;
  const s = Math.floor(now / 1000);
  return Promise.all(
    [...names].sort((a, b) => a[1].localeCompare(b[1])).map(async ([key, name]) => {
      const q = JSON.stringify(key);
      const at = (more: string): string => JSON.stringify(`${key}:${more}`);
      const [waiting, running, due, later] = await Promise.all([count(`LLEN ${q}`), count(`ZCARD ${at("reserved")}`), count(`ZCOUNT ${at("delayed")} -inf ${s}`), count(`ZCOUNT ${at("delayed")} (${s} +inf`)]);
      return { name, waiting: waiting + due, running, later, oldest: null };
    }),
  );
}

/** Reads the queue of a site. What is in the way is said in it. */
export async function queueOf(site: SiteEntry, app: App, now = Date.now()): Promise<Queue> {
  const at = app === "wordpress" ? wpFolder({ site } as Facts) : "";
  const names = [".env", ".env.local", ...(app === "wordpress" ? ["wp-config.php"] : [])];
  const files = Object.fromEntries(await Promise.all(names.map(async (f) => [f, (await textOf(site.name, f)) ?? (at ? await textOf(site.name, at + f) : null)] as const)));
  const how = told(app, files);
  const out = empty(site, app, how.store);
  if (how.note) return { ...out, note: how.note };
  const { settings, services } = await look(site);
  const sources = sourcesOf(site, settings, services, []).filter((s) => s.group === "site");
  const down = (s: Source): boolean => !!s.service && s.service.state !== "running";
  const base = sources.find((s) => s.engine !== "redis");
  const redis = sources.find((s) => s.engine === "redis");
  const kept = how.store === "redis" ? redis : how.store === "database" || how.store === "doctrine" ? base : undefined;
  if (how.store !== "redis" && how.store !== "database" && how.store !== "doctrine") return { ...out, note: `Its queue is on ${how.store}, which Cipi cannot look into.` };
  if (!kept) return { ...out, problem: how.store === "redis" ? "Its queue is in Redis, and Cipi has no Redis at the address of its settings." : "Its queue is in its database, which Cipi cannot find from its settings." };
  if (down(kept)) return { ...out, problem: `${kept.service!.display_name} is not running.`, stopped: kept.service };
  try {
    if (app === "laravel" && how.store === "redis") out.lines = await inRedis(kept.id, now);
    const sql = app === "laravel" ? laravelSql(how.prefix, how.table, now) : app === "symfony" ? symfonySql(how.table, now) : wordpressSql(how.prefix, now);
    if (!base || down(base)) return out;
    // One that fails stops those after it, so each is asked alone. They go on
    // one line to the server, which is given back: there are many sites.
    const id = base.service ? localId(base.engine, base.service.port) : base.id;
    const lane = `${LANE}:${site.name}`;
    const asked: (Outcome | undefined)[] = [];
    try {
      for (const one of sql) asked.push((await dbRun(id, base.database ?? "", lane, [base.engine === "sqlite" ? forSqlite(one) : one], MOST)).outcomes[0]);
    } finally {
      void dbCloseLane(id, lane).catch(() => undefined);
    }
    const first = asked[0]?.error;
    if (first && how.store !== "redis") {
      if (!NO_TABLE.test(first.message)) return { ...out, problem: first.message };
      if (app === "wordpress") return { ...out, note: "It has no plugin that keeps a queue, such as WooCommerce. What WordPress does by itself is under Schedule." };
      return { ...out, problem: "The table of its queue is not in the database yet.", fix: app === "laravel" ? { label: "Make the tables", command: "php artisan migrate" } : { label: "Make the table", command: "php bin/console messenger:setup-transports" } };
    }
    if (app === "laravel") {
      if (how.store !== "redis") out.lines = laravelLines(asked[0]);
      out.failures = numberIn(rowsOf(asked[1])[0]?.["failures"]);
      out.failed = laravelFailed(asked[2]);
      out.batches = laravelBatches(asked[3]);
    } else if (app === "symfony") {
      out.lines = symfonyLines(asked[0]);
      out.failed = symfonyFailed(asked[1]);
      const line = rowsOf(asked[0]).find((r) => textIn(r["queue"]) === "failed");
      out.failures = line ? numberIn(line["waiting"]) + numberIn(line["running"]) + numberIn(line["later"]) : 0;
    } else {
      out.lines = laravelLines({ ...asked[0]!, sets: asked[0]!.sets }).map((l, i) => ({ ...l, name: l.name || "WordPress", oldest: momentOf(textIn(rowsOf(asked[0])[i]?.["oldest"])) }));
      out.failures = numberIn(rowsOf(asked[1])[0]?.["failures"]);
      out.failed = wordpressFailed(asked[2]);
    }
    return out;
  } catch (e) {
    return { ...out, problem: e instanceof Error ? e.message : String((e as { message?: string }).message ?? e) };
  }
}

// ── who does it ──
const WORKS = /queue:(?:work|listen)|horizon|messenger:consume|action-scheduler/;
export const workersOf = (site: string, taken: readonly Taken[]): Taken[] => taken.filter((t) => t.site === site && WORKS.test(t.name));
export const WORKER: Partial<Record<App, string>> = { laravel: "php artisan queue:work --tries=1", symfony: "php bin/console messenger:consume async -vv" };
/** What starts a worker for all its queues: Laravel works on `default` alone
 *  unless the others are named. */
export function workerOf(q: Queue): string | undefined {
  const names = q.lines.map((l) => l.name).filter((n) => /^[\w.:-]+$/.test(n));
  const others = names.filter((n) => n !== "default");
  return q.app === "laravel" && others.length ? `${WORKER.laravel} --queue=${["default", ...others].join(",")}` : WORKER[q.app];
}

/** The command that does one again, or forgets it. Without an id, all. */
export function retryOf(app: App, id: string | null): string[] {
  if (app === "laravel") return ["php", "artisan", "queue:retry", id ?? "all"];
  if (app === "symfony") return ["php", "bin/console", "messenger:failed:retry", ...(id ? [id] : []), "--force", "--no-interaction"];
  return ["wp", "eval", `ActionScheduler_QueueRunner::instance()->process_action( ${Number(id)}, 'Cipi' );`];
}
export function forgetOf(app: App, id: string | null): string[] {
  if (app === "laravel") return id ? ["php", "artisan", "queue:forget", id] : ["php", "artisan", "queue:flush"];
  if (app === "symfony") return ["php", "bin/console", "messenger:failed:remove", ...(id ? [id] : ["--all"]), "--force", "--no-interaction"];
  return ["wp", "eval", `ActionScheduler_Store::instance()->delete_action( ${Number(id)} );`];
}
