/** A one-time code that renews itself as its time runs out. */
import { onUnmounted, ref, watch, type Ref } from "vue";

import type { IpcError } from "@/ipc/client";

import type { OneTimeCode } from "../api";

export interface LiveCode {
  code: Ref<OneTimeCode | null>;
  left: Ref<number>;
  problem: Ref<string>;
}

/** `read` returns null when there is nothing to read; it runs again whenever
 *  `source` changes and when a code expires. */
export function useCode(source: () => unknown, read: () => Promise<OneTimeCode> | null): LiveCode {
  const code = ref<OneTimeCode | null>(null);
  const left = ref(0);
  const problem = ref("");
  let ends = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let turn = 0;

  async function load(): Promise<void> {
    const mine = ++turn;
    const reading = read();
    if (!reading) {
      code.value = null;
      problem.value = "";
      return;
    }
    try {
      const next = await reading;
      if (mine !== turn) return;
      code.value = next;
      left.value = next.seconds_left;
      ends = performance.now() + next.seconds_left * 1000;
      problem.value = "";
    } catch (e) {
      if (mine !== turn) return;
      code.value = null;
      problem.value = (e as IpcError).message;
    }
  }

  function tick(): void {
    if (!code.value) return;
    left.value = Math.max(0, Math.ceil((ends - performance.now()) / 1000));
    if (left.value === 0) void load();
  }

  watch(source, () => void load(), { immediate: true });
  timer = setInterval(tick, 500);
  onUnmounted(() => {
    turn += 1;
    clearInterval(timer);
  });
  return { code, left, problem };
}

/** `492 031`: two halves are easier to read and to type. */
export function spaced(code: string): string {
  const half = Math.ceil(code.length / 2);
  return code.length < 6 ? code : `${code.slice(0, half)} ${code.slice(half)}`;
}
