import { computed, ref, type ComputedRef } from "vue";

/** A server that was given the key of another one for a transfer. */
export interface Introduction {
  /** The server that sends. */
  from: string;
  to: string;
  name: string;
  key: string;
}

const STORE = "cipi.servers.introductions";

function read(): Introduction[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(kept) ? (kept as Introduction[]) : [];
  } catch {
    return [];
  }
}

const all = ref<Introduction[]>(read());
function write(next: Introduction[]): void {
  all.value = next;
  try {
    localStorage.setItem(STORE, JSON.stringify(next));
  } catch {
    return;
  }
}
const others = (from: string, to: string): Introduction[] => all.value.filter((i) => i.from !== from || i.to !== to);

/**
 * Whom this app introduced a server to, and has not undone. It outlives the
 * page and the app: a key trusted for one transfer must not stay unnoticed
 * because the transfer failed or somebody walked away.
 */
export function useIntroductions(from: string): { list: ComputedRef<Introduction[]>; add: (made: Omit<Introduction, "from">) => void; drop: (to: string) => void } {
  return {
    list: computed(() => all.value.filter((i) => i.from === from)),
    add: (made) => write([...others(from, made.to), { from, ...made }]),
    drop: (to) => write(others(from, to)),
  };
}

/** Test-only. */
export function resetIntroductions(): void {
  write([]);
}
