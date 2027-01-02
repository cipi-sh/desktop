import { listen } from "@tauri-apps/api/event";
import { reactive } from "vue";

import type { IpcError } from "@/ipc/client";

import { ignore, keepWatch, readState, scan, seen, stop, type Report, type Running, type Watch } from "./backend";

interface Shown {
  watch: Watch;
  reports: Record<string, Report>;
  running: Running | null;
  queue: string[];
  ready: boolean;
  problem: string;
}

const state = reactive<Shown>({
  watch: { on: false, every: 6, changes: true, tell: true, skip: [], addresses: {} },
  reports: {},
  running: null,
  queue: [],
  ready: false,
  problem: "",
}) as Shown;
let started = false;

async function refresh(): Promise<void> {
  try {
    const now = await readState();
    state.watch = now.watch;
    state.reports = Object.fromEntries(now.reports.map((r) => [r.site, r]));
    state.running = now.running;
    state.queue = now.queue;
    state.problem = "";
  } catch (e) {
    state.problem = (e as IpcError).message;
  }
  state.ready = true;
}

/** The watch over the sites, as the other side tells it. */
export function useSecurity() {
  if (!started) {
    started = true;
    void refresh();
    listen("security-changed", () => void refresh()).catch(() => {});
    listen<Running | null>("security-progress", (event) => (state.running = event.payload)).catch(() => {});
  }
  const change = (more: Partial<Watch>): Promise<void> => {
    state.watch = { ...state.watch, ...more };
    return keepWatch(state.watch);
  };
  const isWaiting = (site: string): boolean => state.queue.includes(site) || state.running?.site === site;
  return { state, refresh, scan, stop, change, ignore, seen, isWaiting };
}
/** For the tests. */
export function resetSecurity(): void {
  started = false;
  Object.assign(state, { watch: { on: false, every: 6, changes: true, tell: true, skip: [], addresses: {} }, reports: {}, running: null, queue: [], ready: false, problem: "" });
}
