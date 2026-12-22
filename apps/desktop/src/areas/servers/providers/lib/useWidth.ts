import { onBeforeUnmount, ref, watch, type Ref } from "vue";

/** The width of an element, 0 while it is not known: a table has the room its
 *  column leaves, which the window does not tell. */
export function useWidth(element: Ref<HTMLElement | null>): Ref<number> {
  const width = ref(0);
  let observer: ResizeObserver | null = null;
  watch(
    element,
    (el) => {
      observer?.disconnect();
      if (!el || typeof ResizeObserver === "undefined") return;
      width.value = el.clientWidth;
      observer = new ResizeObserver(([entry]) => {
        if (entry) width.value = entry.contentRect.width;
      });
      observer.observe(el);
    },
    { flush: "post", immediate: true },
  );
  onBeforeUnmount(() => observer?.disconnect());
  return width;
}
