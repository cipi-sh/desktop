import { watch } from "vue";

import { useToast } from "@/composables/useToast";

import type { ChatStore } from "./useChats";

/** Says when the assistant waits for the user, or is done, and they look
 *  elsewhere. `changed` is called each time it stops or starts. */
export function useChatNews(chats: ChatStore, isSeen: (id: string) => boolean, changed: () => void): void {
  const toast = useToast();
  watch(
    () => Object.values(chats.chats.open).map((c) => [c.id, c.state] as const),
    (now, before) => {
      const was = new Map(before);
      if (now.every(([id, state]) => was.get(id) === state)) return;
      for (const [id, state] of now) {
        if (was.get(id) !== "working" || state === "working") continue;
        if (document.hasFocus() && isSeen(id)) continue;
        if (!document.hasFocus()) void import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().requestUserAttention(w.UserAttentionType.Informational)).catch(() => {});
        toast.info(state === "waiting" ? "The assistant waits for you" : state === "failed" ? "The assistant stopped" : "The assistant is done", chats.chats.open[id]?.title ?? "");
      }
      changed();
    },
  );
}
