/**
 * The browsers that fill in the passwords: `src-tauri/src/areas/vault/browser.rs`.
 * One copy for the window, read again when a browser asks or the user decides.
 */
import { listen } from "@tauri-apps/api/event";
import { computed, readonly, ref } from "vue";

import { call, type IpcError } from "@/ipc/client";

export interface Browser {
  id: string;
  name: string;
  family: "chrome" | "firefox";
  /** Its page of extensions. */
  page: string;
}

/** A browser that was let in. */
export interface Pair {
  id: string;
  name: string;
  since: number;
  used: number;
}

export interface Browsers {
  on: boolean;
  browsers: Browser[];
  pairs: Pair[];
  /** One that asks to be let in, with the number it shows too. */
  waiting: { name: string; number: string } | null;
  /** The folder of the extension. */
  folder: string;
}

const now = ref<Browsers | null>(null);
const problem = ref<IpcError | null>(null);
let started = false;

async function run(command: string, args?: Record<string, unknown>): Promise<boolean> {
  try {
    now.value = await call<Browsers>(command, args);
    problem.value = null;
    return true;
  } catch (e) {
    problem.value = e as IpcError;
    return false;
  }
}

const refresh = (): Promise<boolean> => run("browsers_view");

export function useBrowsers() {
  if (!started) {
    started = true;
    void listen("browsers-changed", () => void refresh()).catch(() => undefined);
    void refresh();
  }
  return {
    now: readonly(now),
    problem: readonly(problem),
    waiting: computed(() => now.value?.waiting ?? null),
    refresh,
    turn: (on: boolean) => run("browsers_turn", { on }),
    decide: (number: string, allow: boolean) => run("browsers_decide", { number, allow }),
    remove: (id: string) => run("browsers_remove", { id }),
    openPage: (id: string) => call<void>("browsers_open", { id }),
  };
}

/** For the tests. */
export function forgetBrowsers(): void {
  now.value = null;
  problem.value = null;
  started = false;
}
