import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

/** Files dropped on the window. Tauri gives their paths, which a page never
 *  sees: a picture can then be saved where it was. */
export function useDrop(take: (paths: string[]) => void): { over: Ref<boolean> } {
  const over = ref(false);
  let stop: (() => void) | undefined;
  let gone = false;
  onMounted(async () => {
    try {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      const deaf = await getCurrentWebview().onDragDropEvent(({ payload }) => {
        over.value = payload.type === "enter" || payload.type === "over";
        if (payload.type === "drop" && payload.paths.length) take(payload.paths);
      });
      if (gone) deaf();
      else stop = deaf;
    } catch {
      // In a browser there is nothing to hear.
    }
  });
  onBeforeUnmount(() => {
    gone = true;
    stop?.();
  });
  return { over };
}
/** A picture that was copied somewhere else. */
export function usePaste(take: (bytes: Uint8Array, name: string) => void): void {
  const onPaste = async (event: ClipboardEvent): Promise<void> => {
    const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    take(new Uint8Array(await file.arrayBuffer()), file.name || "pasted.png");
  };
  onMounted(() => window.addEventListener("paste", onPaste));
  onBeforeUnmount(() => window.removeEventListener("paste", onPaste));
}
