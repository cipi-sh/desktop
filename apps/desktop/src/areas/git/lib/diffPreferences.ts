import { reactive, watch } from "vue";

export type DiffMode = "unified" | "split";

/** How diffs are shown, the same on every screen and the next time. */
export interface DiffPreferences {
  mode: DiffMode;
  /** Lines around a change: 3, 12 or the whole file. */
  context: number;
  ignoreSpace: boolean;
}

const KEY = "cipi.git.diff";
/** What the core takes for "the whole file". */
export const WHOLE_FILE = 100_000;

function read(): DiffPreferences {
  const fallback: DiffPreferences = { mode: "unified", context: 3, ignoreSpace: false };
  try {
    return { ...fallback, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<DiffPreferences>) };
  } catch {
    return fallback;
  }
}

export const diffPreferences = reactive(read());

watch(diffPreferences, (now) => localStorage.setItem(KEY, JSON.stringify(now)));
