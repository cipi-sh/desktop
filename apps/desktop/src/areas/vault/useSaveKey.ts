import { onMounted, onUnmounted } from "vue";

import { matchChord } from "@/lib/shortcuts/chord";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

const SAVE = { mod: true, key: "s" };

/** Saves with Cmd+S or Ctrl+S while the form is on screen. Returns the keys as
 *  shown to the user, for the button's hint. */
export function useSaveKey(save: () => unknown): string {
  function onKeydown(event: KeyboardEvent): void {
    if (!matchChord(event, SAVE, isMac())) return;
    event.preventDefault();
    void save();
  }
  onMounted(() => window.addEventListener("keydown", onKeydown));
  onUnmounted(() => window.removeEventListener("keydown", onKeydown));
  return formatChord(SAVE, isMac());
}
