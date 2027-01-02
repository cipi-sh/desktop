import { computed, reactive, ref } from "vue";

import { openInBrowser, type IpcError } from "@/ipc/client";

import { listServers, signIn, stopSignIn, tryServer, type List, type Offer, type Site } from "./api";

export interface Trouble {
  /** `sign_in`, `refused` and `failed` come from the server. */
  code: string;
  message: string;
}

/** The servers of a project, or of every one, and what happens to them. */
export function useServers(site: () => Site) {
  const list = ref<List | null>(null);
  const error = ref("");
  const trying = reactive(new Set<string>());
  const troubles = reactive<Record<string, Trouble>>({});
  /** The sign-in that waits for the browser. */
  const signing = ref<{ id: string; page: string } | null>(null);

  async function load(): Promise<void> {
    const at = site();
    try {
      const found = await listServers(at);
      if (at !== site()) return;
      list.value = found;
      error.value = "";
    } catch (e) {
      error.value = (e as IpcError).message;
    }
  }

  /** Starts it as an assistant does. Returns what it offers, if it works. */
  async function tryOut(id: string): Promise<Offer | null> {
    if (trying.has(id)) return null;
    trying.add(id);
    delete troubles[id];
    try {
      return await tryServer(site(), id);
    } catch (e) {
      const { code, message } = e as IpcError;
      troubles[id] = { code: code ?? "failed", message };
      return null;
    } finally {
      trying.delete(id);
      await load();
    }
  }

  /** Signs in in the browser, then tries it. */
  async function sign(id: string): Promise<Offer | null> {
    signing.value = { id, page: "" };
    delete troubles[id];
    try {
      await signIn(site(), id, (page) => {
        if (signing.value?.id !== id) return;
        signing.value = { id, page };
        void openInBrowser(page);
      });
    } catch (e) {
      const { code, message } = e as IpcError;
      // Stopped by hand: it still wants a sign-in.
      troubles[id] = code === "stopped" ? { code: "sign_in", message: "It wants you to sign in." } : { code: code ?? "failed", message };
      return null;
    } finally {
      if (signing.value?.id === id) signing.value = null;
    }
    return tryOut(id);
  }
  const stop = (): void => void stopSignIn().catch(() => {});

  const servers = computed(() => list.value?.servers ?? []);
  return { list, servers, error, trying, troubles, signing, load, tryOut, sign, stop };
}
export type Servers = ReturnType<typeof useServers>;
