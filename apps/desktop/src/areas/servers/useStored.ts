import { ref, watch, type Ref } from "vue";

/** A choice of the reader that a page opens on again: a filter, an order. */
export function useStored<T>(name: string, initial: T): Ref<T> {
  const key = `cipi.servers.${name}`;
  const read = (): T => {
    try {
      const kept = localStorage.getItem(key);
      return kept === null ? initial : (JSON.parse(kept) as T);
    } catch {
      return initial;
    }
  };
  const value = ref(read()) as Ref<T>;
  watch(value, (next) => {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return;
    }
  });
  return value;
}
