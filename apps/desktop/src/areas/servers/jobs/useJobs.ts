import { computed, readonly, ref, type ComputedRef, type DeepReadonly, type Ref } from "vue";

import { useToast } from "@/composables/useToast";

import { segment, serverApi, toServerError, type Reply, type ServerError } from "../api";
import { useServers } from "../useServers";
import { cleanOutput, outcomeOf, type JobOutcome, type JobReply } from "./outcome";

/**
 * The jobs the app started on its servers. Cipi runs anything long as a job:
 * the call answers at once with an id, and the id is asked until it ends.
 * They live here and not in a page, so leaving the page, the area or even the
 * app does not lose them.
 *
 * Cipi has no way to stop a job, so nothing here offers one: closing its
 * window only stops watching.
 */
export type JobState = "running" | "done" | "failed" | "lost";

export interface Job {
  key: string;
  server: string;
  id: string;
  /** What it does, as a phrase: "Deploy shop". */
  label: string;
  state: JobState;
  /** Unix milliseconds. */
  startedAt: number;
  endedAt: number | null;
  /** What it has printed so far. */
  output: string;
  /** Set when it ends. */
  outcome: JobOutcome | null;
  result: Record<string, unknown> | null;
  /** Cannot reach the server right now; still asking. */
  waiting: boolean;
}

export interface FollowOptions {
  label: string;
  /** Open its window at once, for something one wants to watch. */
  show?: boolean;
  /** The toast of a good end; the label and "finished" without one. */
  done?: string;
}

export interface UseJobs {
  /** Newest first, with those that ended since the app opened. */
  jobs: DeepReadonly<Ref<Job[]>>;
  running: ComputedRef<Job[]>;
  /** The job whose window is open. */
  opened: ComputedRef<Job | null>;
  /**
   * Follows the job of an answer until it ends. The promise resolves with the
   * ended job, never rejects, and is null when the answer had no job (the work
   * is done already).
   */
  follow: (server: string, reply: Reply<unknown>, options: FollowOptions) => Promise<Job | null>;
  runningOn: (server: string) => Job[];
  open: (key: string) => void;
  close: () => void;
  /** Takes one ended job off the list, or all of them. */
  clear: (key?: string) => void;
  /** Picks up what was still running when the app was closed. */
  resume: () => void;
}

const STORE = "cipi.servers.jobs";
const FIRST_MS = 600;
const EVERY_MS = 1500;
const SLOW_MS = 4000;
/** A server that updates or restarts itself is away for a while. */
const PATIENCE_MS = 10 * 60_000;
const KEEP = 30;

const jobs = ref<Job[]>([]);
const openedKey = ref<string | null>(null);
const waiters = new Map<string, ((job: Job) => void)[]>();
const phrases = new Map<string, string>();
let resumed = false;

const running = computed(() => jobs.value.filter((job) => job.state === "running"));
const opened = computed(() => jobs.value.find((job) => job.key === openedKey.value) ?? null);
const find = (key: string): Job | undefined => jobs.value.find((job) => job.key === key);

function update(key: string, change: Partial<Job>): void {
  jobs.value = jobs.value.map((job) => (job.key === key ? { ...job, ...change } : job));
}

/** What survives the app being closed: which jobs run, never what they print. */
function remember(): void {
  const list = running.value.map(({ server, id, label, startedAt }) => ({ server, id, label, startedAt }));
  try {
    localStorage.setItem(STORE, JSON.stringify(list));
  } catch {
    return;
  }
}

function recall(): Pick<Job, "server" | "id" | "label" | "startedAt">[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    if (!Array.isArray(list)) return [];
    const yesterday = Date.now() - 24 * 3_600_000;
    return list.filter(
      (j) => j && typeof j.server === "string" && typeof j.id === "string" && typeof j.label === "string" && Number(j.startedAt) > yesterday,
    );
  } catch {
    return [];
  }
}

function add(server: string, id: string, label: string, startedAt: number): Job {
  const key = `${server}:${id}`;
  const known = find(key);
  if (known) return known;
  const job: Job = { key, server, id, label, state: "running", startedAt, endedAt: null, output: "", outcome: null, result: null, waiting: false };
  jobs.value = [job, ...jobs.value.filter((other, i) => other.state === "running" || i < KEEP)];
  remember();
  void watch(job);
  return job;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function watch({ key, server, id, startedAt }: Job): Promise<void> {
  const api = serverApi(server);
  let away: number | null = null;
  let pause = FIRST_MS;
  for (;;) {
    await sleep(pause);
    if (!find(key)) return;
    pause = Date.now() - startedAt > 120_000 ? SLOW_MS : EVERY_MS;
    let reply: JobReply;
    try {
      reply = await api.get<JobReply>(`/jobs/${segment(id)}`, { timeout: 20 });
      away = null;
    } catch (e) {
      const error = toServerError(e);
      away ??= Date.now();
      if (!passing(error) || Date.now() - away > PATIENCE_MS) return finish(key, "lost", null, error);
      update(key, { waiting: true });
      pause = SLOW_MS;
      continue;
    }
    if (reply.status === "completed" || reply.status === "failed") {
      return finish(key, reply.status === "completed" ? "done" : "failed", reply);
    }
    update(key, { waiting: false, output: cleanOutput(reply.output ?? "") });
  }
}

/** A 502 while the server restarts its own web server is not the job's end. */
function passing(error: ServerError): boolean {
  return error.connection || error.code === "rate_limited" || error.code === "not_cipi" || (error.status ?? 0) >= 500;
}

function finish(key: string, state: JobState, reply: JobReply | null, lost?: ServerError): void {
  const outcome = outcomeOf(reply ?? {});
  if (lost) outcome.error = `The app lost sight of this job: ${lost.message} It may have finished on the server.`;
  update(key, {
    state,
    waiting: false,
    endedAt: Date.now(),
    outcome,
    result: reply?.result ?? null,
    ...(reply ? { output: outcome.output } : {}),
  });
  remember();
  const job = find(key);
  if (!job) return;
  announce(job);
  for (const resolve of waiters.get(key) ?? []) resolve(job);
  waiters.delete(key);
}

/** Tells the end of a job nobody is watching. One that leaves a password shown
 *  once opens by itself: a toast is no place for it. */
function announce(job: Job): void {
  const phrase = phrases.get(job.key) ?? `${job.label}: finished`;
  phrases.delete(job.key);
  if (openedKey.value === job.key) return;
  if (job.outcome?.secrets.length || (job.state === "done" && job.outcome?.backupFile)) {
    openedKey.value = job.key;
    return;
  }
  const toast = useToast();
  const where = useServers().byId(job.server)?.name;
  const action = { label: "See output", run: () => open(job.key) };
  if (job.state === "done") {
    toast.success(phrase, where, undefined, job.output ? action : undefined);
  } else if (job.outcome?.published) {
    toast.info(`${job.label}: live, with a warning`, job.outcome.error ?? where, 10_000, action);
  } else {
    toast.error(`${job.label}: failed`, [where, job.outcome?.error].filter(Boolean).join(": "), 12_000, action);
  }
}

function follow(server: string, reply: Reply<unknown>, options: FollowOptions): Promise<Job | null> {
  const nested = reply.data as { job_id?: unknown } | null | undefined;
  const id = reply.job_id ?? nested?.job_id;
  if (typeof id !== "string" && typeof id !== "number") return Promise.resolve(null);
  const key = `${server}:${id}`;
  if (options.done) phrases.set(key, options.done);
  const job = add(server, String(id), options.label, Date.now());
  if (options.show) openedKey.value = key;
  if (job.state !== "running") return Promise.resolve(job);
  return new Promise((resolve) => waiters.set(key, [...(waiters.get(key) ?? []), resolve]));
}

function open(key: string): void {
  openedKey.value = key;
}

function close(): void {
  openedKey.value = null;
}

function clear(key?: string): void {
  jobs.value = jobs.value.filter((job) => job.state === "running" || (key !== undefined && job.key !== key));
}

function resume(): void {
  if (resumed) return;
  resumed = true;
  for (const { server, id, label, startedAt } of recall()) add(server, id, label, startedAt);
}

export function useJobs(): UseJobs {
  return {
    jobs: readonly(jobs) as DeepReadonly<Ref<Job[]>>,
    running,
    opened,
    follow,
    runningOn: (server) => running.value.filter((job) => job.server === server),
    open,
    close,
    clear,
    resume,
  };
}

/** Test-only: forgets every job, so that its watcher stops at the next turn. */
export function resetJobs(): void {
  jobs.value = [];
  openedKey.value = null;
  waiters.clear();
  phrases.clear();
  resumed = false;
  localStorage.removeItem(STORE);
}
