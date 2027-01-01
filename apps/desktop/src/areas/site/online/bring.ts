/** Brings the database of an app on a server to this computer, with the people
 *  in it or without. It goes on while the user is elsewhere in the app. */
import { computed, effectScope, reactive, ref, shallowRef, watch, type ComputedRef, type Ref } from "vue";

import { listServers, segment, serverApi, toServerError } from "@/areas/servers/api";
import { keep } from "@/areas/servers/keep";
import { dump } from "@/areas/servers/views/apps/env/text";
import { dbDatabases, dbStart, dbStopJob, dbSuggestMasks, dbTestSaved, type Job, type MaskRule, type MaskSuggestions, type Report } from "@/areas/vault/db/api";
import { family, localId } from "@/areas/vault/db/engines";
import { useJobs } from "@/areas/vault/db/jobs";
import type { Engine as DbEngine } from "@/areas/vault/api";
import { useVault } from "@/areas/vault/useVault";
import { useDaemon } from "@/composables/useDaemon";
import { backupDatabase } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { siteUrl } from "@/lib/siteUrl";

import { Setup } from "../setup/apply";
import { choicesFor, engines, planOf, type Engine, type Facts } from "../setup/plan";
import { gather, toolsFor } from "../setup/useSetup";
import { databaseIn, type Found } from "./settings";

export interface From {
  server: string;
  app: string;
}
export type Stage = "idle" | "finding" | "locked" | "refused" | "unreachable" | "choosing" | "running" | "done" | "failed";

export interface Bring {
  stage: Ref<Stage>;
  /** What is being done, while finding and running. */
  doing: Ref<string>;
  problem: Ref<string>;
  report: Ref<Report | null>;
  source: Ref<{ connection: string; database: string; engine: DbEngine; name: string; size: number | null; sshId: string | null } | null>;
  suggested: Ref<MaskSuggestions | null>;
  /** The servers of this computer it can come to. */
  places: ComputedRef<Engine[]>;
  /** Whether a database of that name is there already. */
  replaces: ComputedRef<boolean>;
  form: { privacy: "anonymous" | "as_is"; place: string; database: string; backup: boolean; rules: Record<string, boolean>; masks: Record<string, MaskRule["mask"]>; empty: Record<string, boolean> };
  job: ComputedRef<Job | null>;
  /** Where the copy of what was here is. */
  saved: Ref<string>;
  from: Ref<From | null>;
  begin: (from: From) => Promise<void>;
  use: (item: string) => Promise<void>;
  start: () => Promise<void>;
  stop: () => void;
  reset: () => void;
}

export const ruleKey = (r: Pick<MaskRule, "schema" | "table" | "column" | "where_column" | "in_values">): string => [r.schema ?? "", r.table, r.column, r.where_column ?? "", ...(r.in_values ?? [])].join("\u0000");
export const tableKey = (schema: string | undefined, table: string): string => `${schema ?? ""}\u0000${table}`;

/** What is asked of the server for a copy. */
export function copyOptions(form: Bring["form"], suggested: MaskSuggestions | null) {
  const empty = (suggested?.tables ?? []).filter((t) => form.empty[tableKey(t.schema, t.name)]).map((t) => ({ schema: t.schema, name: t.name }));
  const left = new Set(empty.map((t) => tableKey(t.schema, t.name)));
  const masks = form.privacy === "as_is" ? [] : (suggested?.suggestions ?? [])
    .filter(({ rule }) => form.rules[ruleKey(rule)] && !left.has(tableKey(rule.schema, rule.table)))
    .map(({ rule }) => ({ ...rule, mask: form.masks[ruleKey(rule)] ?? rule.mask }));
  return { tables: [], structure: true, data: true, drop: true, masks, skip_data: empty };
}

const kept = new Map<string, Bring>();
export function useBring(site: SiteEntry): Bring {
  const there = kept.get(site.name);
  if (there) return there;
  const made = effectScope(true).run(() => create(site)) as Bring;
  kept.set(site.name, made);
  return made;
}

async function settingsOnline({ server, app }: From): Promise<string> {
  const api = serverApi(server);
  try {
    return (await api.get<{ text?: string }>(`/apps/${segment(app)}/env/raw`)).text ?? "";
  } catch (e) {
    if (!toServerError(e).unsupported || toServerError(e).code === "forbidden") throw e;
    return dump((await api.get<{ vars?: Record<string, unknown> }>(`/apps/${segment(app)}/env`)).vars ?? {});
  }
}

function create(site: SiteEntry): Bring {
  const daemon = useDaemon();
  const vault = useVault();
  const jobs = useJobs();
  const stage = ref<Stage>("idle");
  const doing = ref("");
  const problem = ref("");
  const report = shallowRef<Report | null>(null);
  const source = shallowRef<{ connection: string; database: string; engine: DbEngine; name: string; size: number | null; sshId: string | null } | null>(null);
  const suggested = shallowRef<MaskSuggestions | null>(null);
  const facts = shallowRef<Facts | null>(null);
  const from = ref<From | null>(null);
  const saved = ref("");
  const jobId = ref("");
  const form = reactive<Bring["form"]>({ privacy: "anonymous", place: "", database: "", backup: true, rules: {}, masks: {}, empty: {} });
  let found: Found | null = null;
  let turn = 0;
  let stopped = false;

  const places = computed(() => (facts.value && source.value ? engines(facts.value).filter((e) => e.type !== "sqlite" && family(e.type as DbEngine) === family(source.value!.engine)) : []));
  const place = computed(() => places.value.find((p) => p.id === form.place) ?? null);
  const replaces = computed(() => !!place.value?.service && (facts.value?.databases[place.value.service] ?? []).includes(form.database));

  const look = (): Promise<Facts> => gather(site, (secure) => siteUrl({ ...site, secure }, daemon.report.value), daemon.report.value?.mail);

  function fails(to: Stage, e: unknown): void {
    problem.value = (e as Error).message;
    doing.value = "";
    stage.value = to;
  }

  /** From a connection of the vault that opens, to what the user chooses. */
  async function reach(item: string, mine: number, database?: string): Promise<void> {
    stage.value = "finding";
    doing.value = "Going through SSH to the database";
    report.value = null;
    const saved = vault.items.value.find((i) => i.id === item);
    // A copy onto itself would begin by dropping what it is about to read.
    if (saved && saved.via === null && /@(127\.0\.0\.1|localhost|::1)$/.test(saved.detail)) throw new Error("This connection leads to this computer, not to a server.");
    const told = await dbTestSaved(item);
    if (mine !== turn) return;
    const { server } = told;
    const base = { connection: item, name: saved?.name ?? "", sshId: saved?.via ?? null };
    if (!server) {
      source.value = { ...base, database: database ?? "", engine: saved?.engine ?? "mariadb", size: null };
      report.value = told;
      stage.value = "unreachable";
      return;
    }
    doing.value = "Looking for people in it";
    const all = (await dbDatabases(item, true)).filter((d) => !d.system);
    const name = database ?? (all.length === 1 ? all[0]?.name : server.database) ?? "";
    if (!name) throw new Error("This connection does not say which database to use. Choose one in its settings.");
    source.value = { ...base, database: name, engine: server.engine, size: all.find((d) => d.name === name)?.size ?? null };
    const [people, here] = await Promise.all([dbSuggestMasks(item, name), look()]);
    if (mine !== turn) return;
    suggested.value = people;
    facts.value = here;
    const usual = choicesFor(here);
    form.place = places.value.find((p) => p.id === usual.engine)?.id ?? places.value[0]?.id ?? "";
    form.database = usual.database;
    form.backup = true;
    form.privacy = "anonymous";
    form.rules = Object.fromEntries(people.suggestions.map(({ rule }) => [ruleKey(rule), true]));
    form.masks = Object.fromEntries(people.suggestions.map(({ rule }) => [ruleKey(rule), rule.mask]));
    form.empty = Object.fromEntries(people.skip.map((t) => [tableKey(t.schema, t.table), true]));
    stage.value = "choosing";
  }

  async function connect(mine: number): Promise<void> {
    if (!found || !from.value) return;
    const server = (await listServers()).find((s) => s.id === from.value?.server);
    if (!server) throw new Error("This server is not in Servers any more.");
    const { databaseId } = await keep(server, {
      app: from.value.app, ssh: null, webhook: null,
      databases: [{ name: found.name, user: found.user, password: found.password, engine: found.engine, ...(found.host === "127.0.0.1" ? {} : { host: found.host }), port: found.port }],
    });
    if (databaseId && mine === turn) await reach(databaseId, mine, found.name);
  }

  async function begin(next: From): Promise<void> {
    const mine = ++turn;
    from.value = next;
    problem.value = "";
    stage.value = "finding";
    doing.value = `Reading the settings of ${next.app}`;
    try {
      found = databaseIn(await settingsOnline(next));
      if (mine !== turn) return;
      if (!found) throw new Error(`The settings of ${next.app} do not name a database.`);
      await vault.refresh();
      if (!vault.open.value) {
        stage.value = "locked";
        return;
      }
      await connect(mine);
    } catch (e) {
      if (mine === turn) fails("refused", e);
    }
  }
  watch(vault.open, (open) => {
    if (!open || stage.value !== "locked") return;
    const mine = turn;
    stage.value = "finding";
    connect(mine).catch((e: unknown) => fails("refused", e));
  });

  async function use(item: string): Promise<void> {
    const mine = ++turn;
    try {
      await reach(item, mine);
    } catch (e) {
      if (mine === turn) fails("refused", e);
    }
  }

  function ended(id: string): Promise<Job> {
    return new Promise((done) => {
      const there = jobs.jobs.value.find((j) => j.id === id && j.state !== "running");
      if (there) return done(there);
      const off = jobs.onFinished((job) => {
        if (job.id !== id) return;
        off();
        done(job);
      });
    });
  }

  async function start(): Promise<void> {
    const [origin, here] = [source.value, facts.value];
    if (!origin || !here || stage.value === "running") return;
    stage.value = "running";
    problem.value = saved.value = jobId.value = "";
    stopped = false;
    const halt = (): void => {
      if (stopped) throw new Error("Stopped.");
    };
    const tools = toolsFor(site.name, () => site, daemon, (line) => (doing.value = line));
    try {
      const setup = new Setup(here, { ...choicesFor(here), engine: form.place, database: form.database }, tools, site.secure);
      doing.value = "Getting this computer ready";
      const existed = replaces.value;
      const { service, engine } = await setup.prepare();
      const to = localId(engine.type as DbEngine, engine.port);
      if (to === origin.connection) throw new Error("This is the database itself. Choose the one of a server.");
      halt();
      if (existed && form.backup) {
        doing.value = `Saving a copy of ${form.database} as it is`;
        const { downloadDir, join } = await import("@tauri-apps/api/path");
        const path = await join(await downloadDir(), `${form.database}-before-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.sql.gz`);
        await backupDatabase(service, form.database, path);
        saved.value = path;
      }
      halt();
      doing.value = "Copying";
      jobId.value = await dbStart(origin.connection, origin.database, { type: "copy", options: copyOptions(form, suggested.value), to, to_database: form.database });
      const job = await ended(jobId.value);
      if (job.state !== "done") throw new Error(job.state === "stopped" ? "Stopped. What had arrived is there, and the rest is missing." : (job.failure?.message ?? "The copy failed."));
      doing.value = "Pointing the site to it";
      await setup.apply("database");
      if (site.framework === "wordpress") {
        doing.value = "Changing its address to the one here";
        const now = await look();
        if (planOf(now).some((s) => s.id === "address")) await new Setup(now, choicesFor(now), tools, site.secure).apply("address");
      }
      doing.value = "";
      stage.value = "done";
    } catch (e) {
      fails("failed", e);
    }
  }

  return {
    stage, doing, problem, report, source, suggested, places, replaces, form, saved, from,
    job: computed(() => jobs.jobs.value.find((j) => j.id === jobId.value) ?? null),
    begin, use, start,
    stop: () => {
      stopped = true;
      if (jobId.value) void dbStopJob(jobId.value);
    },
    reset: () => {
      turn += 1;
      stage.value = "idle";
      problem.value = doing.value = "";
    },
  };
}
