/**
 * The models that run on this computer: `src-tauri/src/areas/local_ai.rs`. One
 * copy for the window, which follows what comes down wherever one goes.
 */
import { listen } from "@tauri-apps/api/event";
import { computed, readonly, ref } from "vue";

import { useToast } from "@/composables/useToast";
import { call, type IpcError } from "@/ipc/client";

import { useAssistants } from "./useAssistants";

export interface Verdict {
  /** `good` with room to spare, `tight` with half of what it could keep in mind. */
  fit: "good" | "tight" | "no";
  /** The memory it takes while it works. */
  needs: number;
  context: number;
  pace: "quick" | "steady" | "slow" | null;
}
/** How fast it was here, in tokens a second. */
export interface Speed {
  reads: number;
  writes: number;
}
export interface Model extends Verdict {
  id: string;
  name: string;
  maker: string;
  size: number;
  good: string;
  here: boolean;
  speed: Speed | null;
}
/** One the user has, and that is not in the list. */
export interface Other extends Verdict {
  id: string;
  size: number;
  /** Without them it can talk, and not work. */
  tools: boolean;
  speed: Speed | null;
}
export interface Looked extends Verdict {
  id: string;
  size: number;
  tools: boolean | null;
}
export interface Step {
  id: string;
  part: "program" | "model";
  done: number;
  total: number;
}
export interface LocalAi {
  computer: { chip: string; memory: number; graphics: "shared" | "card" | "none"; usable: number; free: number | null };
  runner: { version: string | null; own: boolean; size: number | null };
  best: string | null;
  models: Model[];
  others: Other[];
  loaded: { id: string; size: number; graphics: number } | null;
  coming: Step[];
  spare: number;
}
export type News = ({ event: "going" } & Step) | { event: "ready" | "stopped"; id: string } | { event: "failed"; id: string; why: string };

const view = ref<LocalAi | null>(null);
const error = ref("");
const coming = ref<Record<string, Step>>({});
let started = false;

export const lookFor = (typed: string): Promise<Looked> => call("local_ai_look", { typed });

async function load(): Promise<void> {
  try {
    const now = await call<LocalAi>("local_ai_view");
    view.value = now;
    coming.value = Object.fromEntries(now.coming.map((s) => [s.id, s]));
    error.value = "";
  } catch (e) {
    error.value = (e as IpcError).message;
  }
}

export const nameOf = (id: string): string => view.value?.models.find((m) => m.id === id)?.name ?? id;

/** What the app says of a model on its way. */
export function hearNews(news: News): void {
  const toast = useToast();
  if (news.event === "going") {
    const { event: _, ...step } = news;
    coming.value = { ...coming.value, [news.id]: step };
    return;
  }
  const { [news.id]: _, ...rest } = coming.value;
  coming.value = rest;
  if (news.event === "ready") toast.success(`${nameOf(news.id)} is ready`, "Choose “This computer” in a conversation to use it.", 10_000);
  if (news.event === "failed") toast.error(`Couldn't get ${nameOf(news.id)}`, news.why);
  void load();
  const assistants = useAssistants();
  assistants.forget();
  void assistants.load();
}

export function useLocalAi() {
  if (!started) {
    started = true;
    void listen<News>("local-ai", (e) => hearNews(e.payload)).catch(() => undefined);
  }
  return {
    view: readonly(view),
    error: readonly(error),
    /** What is on its way, by model. */
    coming: readonly(coming),
    busy: computed(() => Object.keys(coming.value).length > 0),
    load,
    async get(id: string): Promise<void> {
      coming.value = { ...coming.value, [id]: { id, part: "model", done: 0, total: 0 } };
      await call("local_ai_get", { id });
    },
    stop: (id: string): Promise<void> => call("local_ai_stop", { id }),
    async remove(id: string): Promise<void> {
      await call("local_ai_remove", { id });
      await load();
      const assistants = useAssistants();
      assistants.forget();
      void assistants.load();
    },
    async measure(id: string): Promise<void> {
      await call("local_ai_try", { id });
      await load();
    },
    async free(): Promise<void> {
      await call("local_ai_free");
      await load();
    },
    async removeRunner(): Promise<void> {
      await call("local_ai_remove_runner");
      await load();
    },
  };
}

/** For the tests. */
export function forgetLocalAi(): void {
  view.value = null;
  error.value = "";
  coming.value = {};
  started = false;
}

// ── in words ──

export function gigabytes(bytes: number, exact = false): string {
  const gb = bytes / 1e9;
  return `${gb >= 10 && !exact ? Math.round(gb) : Math.round(gb * 10) / 10} GB`;
}
/** Memory is sold in the other gigabytes: 16 GB are 16 × 1024³. */
export const memoryOf = (bytes: number): string => `${Math.round(bytes / 1024 ** 3)} GB`;

export const PACES = {
  quick: { name: "Quick answers", says: "It should write faster than you read." },
  steady: { name: "Steady answers", says: "It should write about as fast as you read." },
  slow: { name: "Slow answers", says: "It should write slower than you read: give it something to do and come back." },
} as const;

/** What Claude Code gives a model of this computer to read before the first word. */
const INSTRUCTIONS = 5000;
/** A token is about three quarters of a word. */
export function speedInWords(speed: Speed): string {
  const words = speed.writes * 0.75;
  const wait = Math.round(INSTRUCTIONS / speed.reads);
  const start = wait < 2 ? "starts at once" : wait < 90 ? `starts after about ${wait} seconds` : `starts after about ${Math.round(wait / 60)} minutes`;
  return `Here it writes ${words < 10 ? Math.max(1, Math.round(words * 10) / 10) : Math.round(words)} words a second, and ${start} in a new conversation.`;
}
