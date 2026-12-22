import { onBeforeUnmount, onMounted } from "vue";

/**
 * Runs `look` every `every` ms while the window can be seen, and at once when it
 * gets the focus back: that is when someone comes from their editor or their
 * terminal. Rounds never overlap.
 */
export function useWatching(look: () => Promise<void>, every: number): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let gone = false;

  function plan(): void {
    clearTimeout(timer);
    if (!gone) timer = setTimeout(() => void round(), every);
  }

  async function round(): Promise<void> {
    if (running || gone) return;
    if (document.visibilityState === "hidden") return plan();
    running = true;
    try {
      await look();
    } finally {
      running = false;
      plan();
    }
  }

  const now = (): void => {
    if (document.visibilityState === "visible") void round();
  };

  onMounted(() => {
    globalThis.addEventListener("focus", now);
    document.addEventListener("visibilitychange", now);
    plan();
  });
  onBeforeUnmount(() => {
    gone = true;
    clearTimeout(timer);
    globalThis.removeEventListener("focus", now);
    document.removeEventListener("visibilitychange", now);
  });
}
