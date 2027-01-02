/** Something that is asked again every few seconds while it is looked at. */
import { onMounted, onUnmounted, ref, shallowRef, watch, type Ref, type ShallowRef } from "vue";

export interface Polled<T> {
  data: ShallowRef<T | null>;
  /** Why the last time failed. What came before stays. */
  problem: Ref<string>;
  refresh: () => Promise<void>;
}

/** Asks again every `every` milliseconds, and at once when `on` changes: what
 *  was there is then of something else, and goes. */
export function usePolled<T>(ask: () => Promise<T>, every: number, on: () => unknown = () => 0): Polled<T> {
  const data = shallowRef<T | null>(null);
  const problem = ref("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let turn = 0;
  let gone = false;

  async function refresh(): Promise<void> {
    clearTimeout(timer);
    const mine = ++turn;
    if (document.visibilityState !== "hidden") {
      try {
        const next = await ask();
        if (mine !== turn) return;
        data.value = next;
        problem.value = "";
      } catch (e) {
        if (mine !== turn) return;
        problem.value = e instanceof Error ? e.message : String(e);
      }
    }
    if (!gone) timer = setTimeout(() => void refresh(), every);
  }

  const seen = (): void => void (document.visibilityState === "visible" && refresh());
  onMounted(() => {
    document.addEventListener("visibilitychange", seen);
    void refresh();
  });
  onUnmounted(() => {
    gone = true;
    turn += 1;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", seen);
  });
  watch(on, () => {
    data.value = null;
    void refresh();
  });
  return { data, problem, refresh };
}
