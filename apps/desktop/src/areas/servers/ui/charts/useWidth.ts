import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

/** The width of an element as it is drawn, so that a chart's text and lines keep their size. */
export function useWidth(element: Ref<HTMLElement | null>, fallback = 640): Ref<number> {
  const width = ref(fallback);
  let observer: ResizeObserver | null = null;
  const measure = (): void => {
    width.value = element.value?.clientWidth || fallback;
  };
  onMounted(() => {
    measure();
    if (typeof ResizeObserver === "undefined" || !element.value) return;
    observer = new ResizeObserver(measure);
    observer.observe(element.value);
  });
  onBeforeUnmount(() => observer?.disconnect());
  return width;
}
