import { computed, reactive, type ComputedRef } from "vue";

const drafts = reactive(new Map<string, unknown>());

export interface Draft<T> {
  /** What the page shows: the draft, or what the server has while there is none. */
  value: ComputedRef<T>;
  dirty: ComputedRef<boolean>;
  edit: (change: (draft: T) => void) => void;
  replace: (next: T) => void;
  discard: () => void;
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Changes gathered on a page before they are applied together. They outlive
 * the page, so looking at another section loses nothing, and until something
 * is edited the page follows what the server says.
 */
export function useDraft<T>(key: string, source: () => T): Draft<T> {
  const value = computed(() => (drafts.has(key) ? (drafts.get(key) as T) : source()));
  const dirty = computed(() => drafts.has(key) && JSON.stringify(drafts.get(key)) !== JSON.stringify(source()));
  const replace = (next: T): void => void drafts.set(key, copy(next));
  return {
    value,
    dirty,
    replace,
    edit(change) {
      const next = copy(value.value);
      change(next);
      replace(next);
    },
    discard: () => void drafts.delete(key),
  };
}

/** Test-only: forget every draft. */
export const resetDrafts = (): void => drafts.clear();
