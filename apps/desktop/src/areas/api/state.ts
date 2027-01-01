/** What the area shows now: open requests, folders, dialogs. */
import { reactive, ref, watch } from "vue";

import type { Collection } from "./lib/model";

const read = (key: string): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
};
const TABS = "cipi.api.tabs";
const OPEN = "cipi.api.open";

/** The requests open as tabs, in order. */
export const tabs = ref<string[]>(read(TABS));
/** Collections and folders that show what is in them. */
export const unfolded = reactive(new Set<string>(read(OPEN)));
watch(tabs, (now) => localStorage.setItem(TABS, JSON.stringify(now)), { deep: true });
watch(unfolded, (now) => localStorage.setItem(OPEN, JSON.stringify([...now].slice(-200))));

export function openTab(id: string): void {
  if (!tabs.value.includes(id)) tabs.value = [...tabs.value, id].slice(-20);
}
/** Closes a tab and says which one takes its place. */
export function closeTab(id: string): string | null {
  const at = tabs.value.indexOf(id);
  tabs.value = tabs.value.filter((t) => t !== id);
  return tabs.value[Math.min(at, tabs.value.length - 1)] ?? null;
}
export function unfold(id: string, open = !unfolded.has(id)): void {
  if (open) unfolded.add(id);
  else unfolded.delete(id);
}

/** The dialogs, which the sidebar and the pages both open. */
export const dialogs = reactive<{ bring: string | null; export: Collection | null; environments: boolean }>({ bring: null, export: null, environments: false });
export const query = ref("");
/** The id of what is being renamed in the sidebar. */
export const renaming = ref<string | null>(null);
/** How many times the search was asked for. */
export const wanted = ref(0);
