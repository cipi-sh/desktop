/** Exports, imports and copies: how they are doing, wherever the user is. */
import { listen } from "@tauri-apps/api/event";
import { computed, ref } from "vue";

import { useOperations } from "@/composables/useOperations";
import { useToast } from "@/composables/useToast";
import { openPath, type IpcError } from "@/ipc/client";

import { dbForgetJob, dbJobs, dbStart, dbStopJob, type Job, type Task } from "./api";

const jobs = ref<Job[]>([]);
const finished = new Set<(job: Job) => void>();
let started = false;

const verb: Record<Job["kind"], [running: string, done: string]> = {
  export: ["Exporting", "Exported"],
  import: ["Importing", "Imported"],
  copy: ["Copying", "Copied"],
};

const number = (n: number): string => n.toLocaleString("en-US");

/** "12,480 of about 40,000 rows · orders". */
export function progressText(job: Job): string {
  const { done, total, item } = job.progress;
  const count = total && total >= done ? `${number(done)} of about ${number(total)}` : number(done);
  return [done || total ? count : "", item].filter(Boolean).join(" · ");
}

/** How far a job is, from 0 to 1; null when nobody knows. */
export function progressShare(job: Job): number | null {
  const { done, total } = job.progress;
  return total ? Math.min(1, done / total) : null;
}

export const jobTitle = (job: Job): string => `${verb[job.kind][job.state === "done" ? 1 : 0]} ${job.title}`;

function heard(job: Job): void {
  const at = jobs.value.findIndex((j) => j.id === job.id);
  const before = jobs.value[at];
  if (at < 0) jobs.value = [...jobs.value, job];
  else jobs.value = jobs.value.map((j) => (j.id === job.id ? job : j));
  const operations = useOperations();
  const id = `db-job:${job.id}`;
  if (job.state === "running") {
    const patch = { label: jobTitle(job), detail: progressText(job) };
    if (operations.isRunning(id)) operations.update(id, patch);
    else operations.begin({ id, kind: "database-transfer", ...patch });
    return;
  }
  operations.end(id);
  if (before && before.state !== "running") return;
  for (const tell of finished) tell(job);
  announce(job);
}

function announce(job: Job): void {
  const toast = useToast();
  if (job.state === "stopped") {
    toast.info(`Stopped: ${job.title}`, job.kind === "export" ? "No file was left behind." : undefined);
  } else if (job.state === "failed") {
    const where = job.failure?.line ? `Line ${number(job.failure.line)}: ` : "";
    toast.error(`${verb[job.kind][0]} ${job.title} failed`, `${where}${job.failure?.message ?? ""}`);
  } else {
    const path = job.path;
    const action = path ? { label: "Show file", run: () => void openPath(path) } : undefined;
    if (job.outcome?.failed) toast.info(`${jobTitle(job)}, with problems`, outcomeText(job), 8000, action);
    else toast.success(jobTitle(job), outcomeText(job), undefined, action);
  }
}

/** "1,204 rows in 3.2 s". */
export function outcomeText(job: Job): string {
  const { count = 0, unit = "row", failed = 0 } = job.outcome ?? {};
  const done = `${number(count)} ${count === 1 ? unit : `${unit}s`} in ${seconds(job.took_ms)}`;
  return failed ? `${done}, ${number(failed)} failed` : done;
}

export function seconds(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function useJobs() {
  if (!started) {
    started = true;
    listen<Job>("db-job", (event) => heard(event.payload)).catch(() => {});
    dbJobs()
      .then((known) => {
        const heardOf = new Set(jobs.value.map((j) => j.id));
        jobs.value = [...known.filter((j) => !heardOf.has(j.id)), ...jobs.value];
      })
      .catch(() => {});
  }
  return {
    jobs,
    running: computed(() => jobs.value.filter((j) => j.state === "running")),
    /** Starts a job. Returns whether it did. */
    start: async (connection: string, database: string, task: Task): Promise<boolean> => {
      try {
        await dbStart(connection, database, task);
        return true;
      } catch (e) {
        useToast().error("Couldn't start", (e as IpcError).message);
        return false;
      }
    },
    stop: (id: string): Promise<void> => dbStopJob(id),
    forget: async (id: string): Promise<void> => {
      jobs.value = jobs.value.filter((j) => j.id !== id);
      await dbForgetJob(id);
    },
    /** Calls `tell` when a job ends; returns what stops that. */
    onFinished: (tell: (job: Job) => void): (() => void) => {
      finished.add(tell);
      return () => finished.delete(tell);
    },
  };
}
