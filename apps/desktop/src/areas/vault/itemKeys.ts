/** The keys that act on the open item, wherever a page shows one. */
import { codeName } from "./codes";
import { onMounted, onUnmounted } from "vue";

import { isEditable } from "@/lib/desktop";
import { matchChord, type Chord } from "@/lib/shortcuts/chord";
import { isMac } from "@/lib/shortcuts/platform";

import { copyCode, copyField, mainField } from "./actions";
import type { ItemSummary } from "./api";

export interface ItemKeyActions {
  /** The item the keys act on; null while there is none, or while editing. */
  item: () => ItemSummary | null;
  edit: () => void;
  move: () => void;
  trash: () => void;
  /** Other keys of the page. Returns whether it took the event. */
  other?: (event: KeyboardEvent, typing: boolean) => boolean;
}

/** The drawer an item opens in over a narrow window; its `data-testid`. */
export const ITEM_DRAWER = "project-item";

/** Whether a dialog, a menu or a popover above the item has the keyboard. */
export function layerOpen(): boolean {
  return document.querySelector(`[role="alertdialog"], [role="menu"], [role="dialog"]:not([data-testid="${ITEM_DRAWER}"])`) !== null;
}

function selectingText(): boolean {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    if (field.selectionStart !== field.selectionEnd) return true;
  }
  return !!window.getSelection()?.toString();
}

export const USERNAME = { mod: true, key: "c" } satisfies Chord;
export const SECRET = { mod: true, shift: true, key: "c" } satisfies Chord;
export const CODE = { mod: true, alt: true, code: "KeyC" } satisfies Chord;

/** Returns whether the event was one of the item's keys. */
function act(event: KeyboardEvent, item: ItemSummary, actions: ItemKeyActions, typing: boolean): boolean {
  const mac = isMac();
  if (matchChord(event, CODE, mac)) {
    if (item.codes.length) void copyCode(item.id, 0, codeName(item.codes, 0));
    return item.codes.length > 0;
  }
  if (matchChord(event, SECRET, mac)) {
    const field = mainField(item.kind);
    if (field) void copyField(item.id, field.key, field.label);
    return field !== null;
  }
  if (matchChord(event, USERNAME, mac)) {
    if (selectingText() || item.kind !== "login" || !item.detail) return false;
    void copyField(item.id, "username");
    return true;
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey || item.trashed_at !== null) return false;
  const key = event.key.toLowerCase();
  if (key === "e") actions.edit();
  else if (key === "m") actions.move();
  else if (event.key === "Delete" || event.key === "Backspace") actions.trash();
  else return false;
  return true;
}

export function useItemKeys(actions: ItemKeyActions): void {
  function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || layerOpen()) return;
    const typing = isEditable(event.target) || event.target instanceof HTMLSelectElement;
    const item = actions.item();
    if ((item && act(event, item, actions, typing)) || actions.other?.(event, typing)) event.preventDefault();
  }
  onMounted(() => window.addEventListener("keydown", onKeydown));
  onUnmounted(() => window.removeEventListener("keydown", onKeydown));
}
