import { getCurrentWebview } from "@tauri-apps/api/webview";
import { onMounted, onUnmounted, ref, type Ref } from "vue";

/**
 * Files dragged from the desktop over `root`. The webview says where they are
 * in the window; a folder under them (`data-folder`) is where they land.
 */
export function useFileDrop(
  root: Ref<HTMLElement | null>,
  onDrop: (paths: string[], folder: string | null) => void,
): { over: Ref<boolean>; target: Ref<string | null> } {
  const over = ref(false);
  const target = ref<string | null>(null);
  let stop: (() => void) | null = null;
  let gone = false;

  function follow(position: { x: number; y: number }): void {
    const ratio = globalThis.devicePixelRatio || 1;
    const element = document.elementFromPoint(position.x / ratio, position.y / ratio);
    over.value = element !== null && root.value?.contains(element) === true;
    const row = over.value ? element?.closest<HTMLElement>("[data-folder]") : null;
    target.value = row?.dataset.path ?? null;
  }

  onMounted(async () => {
    try {
      const unlisten = await getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (payload.type === "leave") {
          over.value = false;
          target.value = null;
          return;
        }
        follow(payload.position);
        if (payload.type !== "drop") return;
        const [land, folder] = [over.value, target.value];
        over.value = false;
        target.value = null;
        if (land) onDrop(payload.paths, folder);
      });
      if (gone) unlisten();
      else stop = unlisten;
    } catch {
      stop = null;
    }
  });
  onUnmounted(() => {
    gone = true;
    stop?.();
  });
  return { over, target };
}
