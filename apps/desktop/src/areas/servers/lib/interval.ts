import { onMounted, onUnmounted } from "vue";

/** Runs something every so often while the page is open and the window in view. */
export function useIntervalFn(run: () => void, everyMs: number): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  onMounted(() => {
    timer = setInterval(() => {
      if (document.visibilityState !== "hidden") run();
    }, everyMs);
  });
  onUnmounted(() => clearInterval(timer));
}
