import { ref, watch, type Ref } from "vue";

/** A choice that is remembered on this computer. */
export function kept<T>(key: string, start: T): Ref<T> {
  let first = start;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) first = JSON.parse(raw) as T;
  } catch {
    // Unreadable: the usual.
  }
  const value = ref(first) as Ref<T>;
  watch(value, (now) => localStorage.setItem(key, JSON.stringify(now)), { deep: true });
  return value;
}

export const wrapLines = kept("cipi.code.wrap", false);
export const treeWidth = kept("cipi.code.tree", 240);
export const chatWidth = kept("cipi.code.chat", 380);
export const dockHeight = kept("cipi.code.dock", 240);
export const chatShown = kept("cipi.code.chatShown", true);
/** Whether the column of the files is there. */
export const sideShown = kept("cipi.code.side", true);
