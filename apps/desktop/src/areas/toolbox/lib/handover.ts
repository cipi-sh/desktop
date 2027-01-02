import { shallowRef, watch } from "vue";

/**
 * A text on its way to a tool: from the box of the home page, from another tool,
 * or from the rest of the app. It is taken once and then forgotten, and it never
 * goes in the address of the page: it may be a token.
 */
const waiting = shallowRef<{ tool: string; text: string } | null>(null);

export function handOver(tool: string, text: string): void {
  waiting.value = { tool, text };
}

/** In the setup of a tool: gives it what waits for it, now and while its page is
 *  open. What was for another tool is left alone. */
export function receive(tool: string, take: (text: string) => void): void {
  watch(
    waiting,
    (parcel) => {
      if (parcel?.tool !== tool) return;
      waiting.value = null;
      take(parcel.text);
    },
    { immediate: true },
  );
}

/** For the specs. */
export const forgetHandOver = (): void => void (waiting.value = null);
