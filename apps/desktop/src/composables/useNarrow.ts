import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

/** Whether `element` is narrower than `width` px: two columns of code need room
 *  that depends on the pane, not on the window. */
export function useNarrow(element: Ref<HTMLElement | null>, width: number): Ref<boolean> {
  const narrow = ref(false);
  let observer: ResizeObserver | null = null;
  onMounted(() => {
    if (!element.value || typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver(([entry]) => {
      narrow.value = entry.contentRect.width < width;
    });
    observer.observe(element.value);
  });
  onBeforeUnmount(() => observer?.disconnect());
  return narrow;
}
