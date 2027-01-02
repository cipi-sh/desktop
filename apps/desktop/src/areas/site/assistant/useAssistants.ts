import { ref, type Ref } from "vue";

import type { IpcError } from "@/ipc/client";

import { assistantModels, assistantsOverview, type Agent, type Overview, type ReadyAccount } from "./api";

const overview = ref<Overview | null>(null);
const loading = ref(false);
const error = ref("");
const models = new Map<string, string[]>();
let asked: Promise<void> | null = null;

async function load(): Promise<void> {
  asked ??= (async () => {
    loading.value = true;
    try {
      overview.value = await assistantsOverview();
      error.value = "";
    } catch (e) {
      error.value = (e as IpcError).message;
    } finally {
      loading.value = false;
      asked = null;
    }
  })();
  return asked;
}

/** The assistants of this computer and the accounts they can use. */
export function useAssistants(): {
  overview: Ref<Overview | null>;
  loading: Ref<boolean>;
  error: Ref<string>;
  load: () => Promise<void>;
  account: (id: string) => ReadyAccount | undefined;
  /** The account to start with: the one asked for, or the first that is ready. */
  best: (agent?: Agent, id?: string) => ReadyAccount | undefined;
  modelsFor: (account: string) => Promise<string[]>;
  /** Asks again which models there are. */
  forget: () => void;
} {
  const account = (id: string): ReadyAccount | undefined => overview.value?.accounts.find((a) => a.id === id);
  return {
    overview, loading, error, load, account,
    best: (agent, id) => {
      const all = overview.value?.accounts ?? [];
      const mine = all.filter((a) => !agent || a.agent === agent);
      return mine.find((a) => a.id === id && a.ready) ?? mine.find((a) => a.ready) ?? all.find((a) => a.ready) ?? mine[0];
    },
    forget: () => models.clear(),
    modelsFor: async (id) => {
      const known = models.get(id);
      if (known) return known;
      const found = await assistantModels(id).catch(() => []);
      if (found.length) models.set(id, found);
      return found;
    },
  };
}
