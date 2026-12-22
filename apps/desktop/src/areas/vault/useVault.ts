import { listen } from "@tauri-apps/api/event";
import { computed, readonly, ref, type ComputedRef, type DeepReadonly, type Ref } from "vue";

import type { IpcError } from "@/ipc/client";

import { vaultContents, vaultStatus, type ItemSummary, type VaultContents, type VaultStatus } from "./api";

/**
 * The vault as every view sees it: one copy of its status and its lists for
 * the whole window, read on first use and again whenever the vault changes,
 * in this window or in another.
 */
export interface UseVault {
  status: DeepReadonly<Ref<VaultStatus | null>>;
  open: ComputedRef<boolean>;
  projects: ComputedRef<VaultContents["projects"]>;
  /** Items out of the trash. */
  items: ComputedRef<ItemSummary[]>;
  trash: ComputedRef<ItemSummary[]>;
  /** True until the first answer. */
  loading: DeepReadonly<Ref<boolean>>;
  /** Why the vault could not be read, when it is not simply locked. */
  error: DeepReadonly<Ref<IpcError | null>>;
  refresh: () => Promise<void>;
}

const status = ref<VaultStatus | null>(null);
const contents = ref<VaultContents>({ projects: [], items: [] });
const loading = ref(true);
const error = ref<IpcError | null>(null);
let started = false;
let latest = 0;

/** Reads the status, then the lists if they can be read. Only the newest of
 *  several overlapping reads is kept. */
async function refresh(): Promise<void> {
  const mine = ++latest;
  try {
    const next = await vaultStatus();
    const lists = next.state === "open" ? await vaultContents() : { projects: [], items: [] };
    if (mine !== latest) return;
    status.value = next;
    contents.value = lists;
    error.value = null;
  } catch (e) {
    if (mine === latest) error.value = e as IpcError;
  } finally {
    if (mine === latest) loading.value = false;
  }
}

const open = computed(() => status.value?.state === "open");
const projects = computed(() => contents.value.projects);
const items = computed(() => contents.value.items.filter((i) => i.trashed_at === null));
const trash = computed(() => contents.value.items.filter((i) => i.trashed_at !== null));

/** The vault as it is known so far, without opening it. */
export function peekVault(): UseVault {
  return { status: readonly(status), open, projects, items, trash, loading: readonly(loading), error: readonly(error), refresh };
}

export function useVault(): UseVault {
  if (!started) {
    started = true;
    void refresh();
    listen("vault-changed", () => void refresh()).catch(() => {});
  }
  return peekVault();
}
