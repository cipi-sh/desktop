import { inject, onUnmounted, type InjectionKey, type ShallowRef } from "vue";

import { receive } from "./handover";

/** What the page around a tool can do for it: see `views/ToolView.vue`. */
export interface ToolFrame {
  /** Takes a text as if it had been typed where it belongs. */
  take?: (text: string) => void;
  /** Fills the tool with made-up data. */
  example?: () => void;
  clear?: () => void;
  /** Whether there is nothing to clear. */
  empty?: () => boolean;
  /** Does it again, for the keys that refresh a page. */
  again?: () => void;
}

export const FRAME: InjectionKey<ShallowRef<ToolFrame | null>> = Symbol("toolbox.frame");

/** Every tool calls it at the end of its setup. */
export function useTool(id: string, frame: ToolFrame): void {
  const shown = inject(FRAME, null);
  if (shown) {
    shown.value = frame;
    // The next tool may have put its own there before this one goes.
    onUnmounted(() => {
      if (shown.value === frame) shown.value = null;
    });
  }
  if (frame.take) receive(id, frame.take);
}
