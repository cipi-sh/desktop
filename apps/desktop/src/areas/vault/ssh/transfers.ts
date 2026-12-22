import { reactive, ref, type Ref } from "vue";

import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { sshFilesTaken, sshLocalTaken, sshTransferCancel, sshTransferStart, type Conflict, type Job, type Progress } from "./api";
import { plural, uid } from "./lib";
import type { Session } from "./sessions";

export interface Transfer {
  key: string;
  /** The engine's id, once it has started. */
  id: string | null;
  session: string;
  kind: Job["kind"];
  /** What is on the move: a name, or how many. */
  label: string;
  items: number;
  /** Where to: a folder of the server, or of this computer. */
  folder: string;
  progress: Progress;
  /** Bytes a second, lately. */
  speed: number;
}

/** Names already there, waiting for the user to say what to do with them. */
export interface ConflictAsk {
  session: string;
  names: string[];
  folder: string;
  answer: (choice: Conflict | null) => void;
}

const transfers = ref<Transfer[]>([]) as Ref<Transfer[]>;
const conflictAsk = ref<ConflictAsk | null>(null) as Ref<ConflictAsk | null>;

const NOTHING_YET: Progress = {
  files: 0,
  files_done: 0,
  bytes: 0,
  bytes_done: 0,
  skipped: 0,
  failed: 0,
  current: "",
  failures: [],
  state: "running",
  problem: null,
};

/** The last part of a path, of this computer or of a server. */
export const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

const named = (paths: string[]): string => (paths.length === 1 ? baseName(paths[0]) : plural(paths.length, "item"));

/** How far it is, from 0 to 1. Bytes say it better than files, if there are any. */
export function fraction(p: Progress): number {
  if (p.state === "done") return 1;
  if (p.bytes > 0) return Math.min(1, p.bytes_done / p.bytes);
  return p.files > 0 ? Math.min(1, p.files_done / p.files) : 0;
}

/** What a job counts: deleting takes folders one by one too. */
export const unit = (kind: Job["kind"]): string => (kind === "delete" ? "item" : "file");

/** How it ended, in a sentence. */
export function outcome(t: Pick<Transfer, "kind" | "progress">): string {
  const p = t.progress;
  const verb = { upload: "Uploaded", download: "Downloaded", delete: "Deleted" }[t.kind];
  if (p.state === "failed") return p.problem ?? "It did not work.";
  if (p.state === "cancelled") return `Stopped after ${plural(p.files_done, unit(t.kind))}`;
  const parts = [`${verb} ${plural(p.files_done, unit(t.kind))}`];
  if (p.skipped) parts.push(`${p.skipped} skipped`);
  if (p.failed) parts.push(`${p.failed} failed`);
  return parts.join(", ");
}

/** Bytes a second out of the samples of the last few seconds. */
export function speedMeter(): (bytes: number, now: number) => number {
  let samples: { bytes: number; at: number }[] = [];
  return (bytes, now) => {
    samples = [...samples.filter((s) => now - s.at < 4000), { bytes, at: now }];
    const first = samples[0];
    const span = now - first.at;
    return span < 250 ? 0 : ((bytes - first.bytes) / span) * 1000;
  };
}

function ask(session: Session, names: string[], folder: string): Promise<Conflict | null> {
  return new Promise((resolve) => {
    conflictAsk.value = {
      session: session.key,
      names,
      folder,
      answer: (choice) => {
        conflictAsk.value = null;
        resolve(choice);
      },
    };
  });
}

/** Starts a job and follows it. Resolves when it is over. */
async function run(session: Session, job: Job, folder: string): Promise<Transfer | null> {
  if (!session.id) return null;
  const engine = session.id;
  const speed = speedMeter();
  const moved = job.kind === "delete" ? job.paths : job.sources;
  const transfer = reactive<Transfer>({
    key: uid(),
    id: null,
    session: session.key,
    kind: job.kind,
    label: named(moved),
    items: moved.length,
    folder,
    progress: { ...NOTHING_YET },
    speed: 0,
  });
  transfers.value.unshift(transfer);
  await new Promise<void>((resolve) => {
    sshTransferStart(engine, job, (progress) => {
      transfer.progress = progress;
      transfer.speed = speed(progress.bytes_done, Date.now());
      if (progress.state !== "running") resolve();
    }).then(
      (id) => (transfer.id = id),
      (e: IpcError) => {
        transfer.progress = { ...NOTHING_YET, state: "failed", problem: e.message };
        resolve();
      },
    );
  });
  void session.files?.refresh();
  const p = transfer.progress;
  if (p.state === "failed" || p.failed > 0) useToast().error(`${session.name}: ${outcome(transfer)}`, p.failures[0]?.reason);
  return transfer;
}

async function upload(session: Session, sources: string[], folder: string): Promise<void> {
  if (!session.id || sources.length === 0) return;
  const taken = await sshFilesTaken(session.id, folder, sources.map(baseName));
  const conflict = taken.length ? await ask(session, taken, folder) : "keep_both";
  if (!conflict) return;
  await run(session, { kind: "upload", sources, folder, conflict }, folder);
}

async function download(session: Session, sources: string[], folder: string): Promise<Transfer | null> {
  if (!session.id || sources.length === 0) return null;
  const taken = await sshLocalTaken(folder, sources.map(baseName));
  const conflict = taken.length ? await ask(session, taken, folder) : "keep_both";
  if (!conflict) return null;
  return run(session, { kind: "download", sources, folder, conflict }, folder);
}

export interface UseTransfers {
  transfers: Ref<Transfer[]>;
  conflictAsk: Ref<ConflictAsk | null>;
  upload: typeof upload;
  download: typeof download;
  remove: (session: Session, paths: string[]) => Promise<Transfer | null>;
  cancel: (transfer: Transfer) => void;
  /** Takes the ones that are over off the list. */
  clear: (session: string) => void;
}

/** What is being copied or deleted, in every session. */
export function useTransfers(): UseTransfers {
  return {
    transfers,
    conflictAsk,
    upload,
    download,
    remove: (session, paths) =>
      run(session, { kind: "delete", paths }, session.files?.state.path ?? ""),
    cancel: (transfer) => {
      if (transfer.id) void sshTransferCancel(transfer.id).catch(() => {});
    },
    clear: (session) => {
      transfers.value = transfers.value.filter((t) => t.session !== session || t.progress.state === "running");
    },
  };
}
