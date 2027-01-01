import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from "vue";

import { readFile, writeFile } from "@/areas/site/api";
import type { IpcError } from "@/ipc/client";

import { FOLDER } from "./api";
import { useBriefs } from "./store";

export interface Text {
  text: Ref<string>;
  state: Ref<"loading" | "ready" | "gone">;
  /** Something else changed it while it was being changed here. */
  conflict: Ref<boolean>;
  saved: ComputedRef<boolean>;
  error: Ref<string>;
  /** Writes what is left, now. */
  flush: () => Promise<void>;
  takeTheirs: () => Promise<void>;
  keepMine: () => Promise<void>;
}

/** A file of a brief that saves itself, and follows what others write in it. */
export function useText(site: string, path: string, { create, wait = 700 }: { create?: string; wait?: number } = {}): Text {
  const { piece, look } = useBriefs();
  const at = `${FOLDER}/${path}`;
  const [text, last, error] = [ref(""), ref(""), ref("")];
  const state = ref<"loading" | "ready" | "gone">("loading");
  const conflict = ref(false);
  let stamp: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy: Promise<void> | null = null;

  async function load(): Promise<void> {
    try {
      const now = await readFile(site, at);
      // Written while it was being read.
      if (state.value === "ready" && text.value !== last.value) return;
      [text.value, last.value, stamp] = [now.text, now.text, now.stamp];
      state.value = "ready";
    } catch (e) {
      const { code, message } = e as IpcError;
      if (code === "not_found" && create !== undefined) {
        [text.value, last.value, stamp] = [create, create, null];
        state.value = "ready";
      } else {
        state.value = "gone";
        error.value = message;
      }
    }
  }
  async function save(anyway = false): Promise<void> {
    clearTimeout(timer);
    if (busy) await busy;
    if (state.value !== "ready" || text.value === last.value || (conflict.value && !anyway)) return;
    const mine = text.value;
    busy = (async () => {
      try {
        stamp = await writeFile(site, at, mine, anyway ? null : stamp);
        last.value = mine;
        conflict.value = false;
        error.value = "";
        void look([site]).catch(() => {});
      } catch (e) {
        const { code, message } = e as IpcError;
        if (code === "changed") conflict.value = true;
        else error.value = message;
      }
    })();
    await busy;
    busy = null;
  }

  watch(text, (now) => {
    clearTimeout(timer);
    if (now !== last.value) timer = setTimeout(() => void save(), wait);
  });
  watch(() => piece(site, path)?.text, (theirs) => {
    if (theirs === undefined || theirs === null || theirs === last.value || busy) return;
    if (text.value === last.value) void load();
  });
  void load();
  onBeforeUnmount(() => void save());
  return {
    text, state, conflict, error,
    saved: computed(() => text.value === last.value),
    flush: () => save(),
    takeTheirs: async () => {
      text.value = last.value;
      conflict.value = false;
      await load();
    },
    keepMine: () => save(true),
  };
}
