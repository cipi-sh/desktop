import { useTemplateRef, watch, type ShallowRef } from "vue";

/**
 * Keeps a streamed log box pinned to its bottom: each time `length` changes the
 * box scrolls to its end, after the DOM has updated. `name` is the `ref="…"` of
 * the scrolling element in the component's template.
 */
export function useAutoScroll(
  name: string,
  length: () => number,
): Readonly<ShallowRef<HTMLElement | null>> {
  const box = useTemplateRef<HTMLElement>(name);
  watch(
    length,
    () => {
      const el = box.value;
      if (el) el.scrollTop = el.scrollHeight;
    },
    { flush: "post" },
  );
  return box;
}
