import { listen } from "@tauri-apps/api/event";
import { computed, readonly, ref, type ComputedRef, type DeepReadonly, type Ref } from "vue";

import { listServers, toServerError, type Server, type ServerError } from "./api";

/**
 * The servers as every view sees them: one list for the whole window, read on
 * first use and again whenever it changes, or a server starts or stops
 * answering.
 */
export interface UseServers {
  servers: DeepReadonly<Ref<Server[]>>;
  /** True until the first answer. */
  loading: DeepReadonly<Ref<boolean>>;
  error: DeepReadonly<Ref<ServerError | null>>;
  /** The server last worked on, so the area comes back to it. */
  current: ComputedRef<Server | null>;
  byId: (id: string) => Server | null;
  select: (id: string) => void;
  refresh: () => Promise<void>;
}

const CURRENT_KEY = "cipi.servers.current";

const servers = ref<Server[]>([]);
const loading = ref(true);
const error = ref<ServerError | null>(null);
const currentId = ref<string | null>(remembered());
let started = false;
let latest = 0;

function remembered(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}

async function refresh(): Promise<void> {
  const mine = ++latest;
  try {
    const next = await listServers();
    if (mine !== latest) return;
    servers.value = next;
    error.value = null;
  } catch (e) {
    if (mine === latest) error.value = toServerError(e);
  } finally {
    if (mine === latest) loading.value = false;
  }
}

function byId(id: string): Server | null {
  return servers.value.find((s) => s.id === id) ?? null;
}

const current = computed(() => (currentId.value ? byId(currentId.value) : null) ?? servers.value[0] ?? null);

function select(id: string): void {
  currentId.value = id;
  try {
    localStorage.setItem(CURRENT_KEY, id);
  } catch {
    return;
  }
}

export function useServers(): UseServers {
  if (!started) {
    started = true;
    void refresh();
    listen("servers-changed", () => void refresh()).catch(() => {});
  }
  return { servers: readonly(servers), loading: readonly(loading), error: readonly(error), current, byId, select, refresh };
}

/** Test-only: back to a list nobody has read yet. */
export function resetServers(): void {
  started = false;
  latest += 1;
  servers.value = [];
  loading.value = true;
  error.value = null;
  currentId.value = null;
}
