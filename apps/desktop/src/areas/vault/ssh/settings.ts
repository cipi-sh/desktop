import { ref, watch, type Ref } from "vue";

/** What the user chose for every terminal and file list, kept on this computer. */
function stored<T>(key: string, fallback: T): Ref<T> {
  const name = `cipi.ssh.${key}`;
  let initial = fallback;
  try {
    const saved = localStorage.getItem(name);
    if (saved !== null) initial = JSON.parse(saved) as T;
  } catch {
    initial = fallback;
  }
  const value = ref(initial) as Ref<T>;
  watch(value, (next) => localStorage.setItem(name, JSON.stringify(next)));
  return value;
}

export const FONT_SIZES = { min: 9, max: 24, standard: 13 } as const;

export const fontSize = stored<number>("fontSize", FONT_SIZES.standard);
export const copyOnSelect = stored("copyOnSelect", false);
export const showHidden = stored("showHidden", false);
export const snippetsShown = stored("snippets", false);
export const listFilter = stored<"all" | "favourites" | "recent" | "production">("filter", "all");

/** A step of the font size; 0 goes back to the standard one. */
export function zoom(step: -1 | 0 | 1): void {
  const next = step === 0 ? FONT_SIZES.standard : fontSize.value + step;
  fontSize.value = Math.min(FONT_SIZES.max, Math.max(FONT_SIZES.min, next));
}
