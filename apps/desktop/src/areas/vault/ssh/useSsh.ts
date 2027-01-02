import { computed, effectScope, ref, watch, type ComputedRef, type Ref } from "vue";

import type { ItemSummary } from "@/areas/vault/api";
import { useVault } from "@/areas/vault/useVault";
import type { IpcError } from "@/ipc/client";

import { sshBook, type ConnectionDetails, type KeyDetails, type SshBook } from "./api";

/** An SSH item with both what every list shows and how it connects. */
export type Connection = Omit<ItemSummary, "environment"> & ConnectionDetails;
export type SshKeyItem = Omit<ItemSummary, "environment"> & KeyDetails;

export interface UseSsh {
  connections: ComputedRef<Connection[]>;
  keys: ComputedRef<SshKeyItem[]>;
  knownHosts: ComputedRef<SshBook["known_hosts"]>;
  snippets: ComputedRef<SshBook["snippets"]>;
  book: Ref<SshBook | null>;
  /** True until the first answer. */
  loading: ComputedRef<boolean>;
  error: Ref<IpcError | null>;
  refresh: () => Promise<void>;
  connection: (id: string | null) => Connection | undefined;
  projectName: (id: string | null) => string | undefined;
}

const book = ref<SshBook | null>(null);
const error = ref<IpcError | null>(null);
let latest = 0;
let shared: UseSsh | null = null;

async function refresh(): Promise<void> {
  const mine = ++latest;
  try {
    const next = await sshBook();
    if (mine !== latest) return;
    book.value = next;
    error.value = null;
  } catch (e) {
    if (mine === latest) error.value = e as IpcError;
  }
}

/**
 * Everything the vault knows about SSH, one copy for the window. It is read
 * again whenever the vault's own lists are, in a scope of its own: in that of
 * the page that asked first it would stop when the page closes, and servers
 * saved after that would have no name and no place in the list.
 */
export function useSsh(): UseSsh {
  if (shared) return shared;
  return (shared = effectScope(true).run(make) as UseSsh);
}

function make(): UseSsh {
  const vault = useVault();
  const items = computed(() => new Map(vault.items.value.map((i) => [i.id, i])));

  function joined<T extends { id: string }>(details: readonly T[] | undefined): (ItemSummary & T)[] {
    return (details ?? []).flatMap((d) => {
      const item = items.value.get(d.id);
      return item ? [{ ...item, ...d }] : [];
    });
  }

  const connections = computed(() => joined(book.value?.connections));
  const byId = computed(() => new Map(connections.value.map((c) => [c.id, c])));
  watch(
    [vault.open, vault.items],
    ([open]) => {
      if (open) void refresh();
      else book.value = null;
    },
    { immediate: true },
  );
  return {
    connections,
    keys: computed(() => joined(book.value?.keys)),
    knownHosts: computed(() => book.value?.known_hosts ?? []),
    snippets: computed(() => book.value?.snippets ?? []),
    book,
    loading: computed(() => book.value === null && error.value === null),
    error,
    refresh,
    connection: (id) => (id ? byId.value.get(id) : undefined),
    projectName: (id) => vault.projects.value.find((p) => p.id === id)?.name,
  };
}
