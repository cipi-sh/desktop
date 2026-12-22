/**
 * One unsaved form at a time, for the whole vault. Whatever would throw it
 * away asks first: another item, another page, a delete.
 */
import { computed, ref, type ComputedRef, type Ref } from "vue";

const dirty = ref(false);
const asking = ref(false);
let answer: ((leave: boolean) => void) | null = null;

export interface Unsaved {
  /** Whether a form has changes that would be lost. */
  dirty: Ref<boolean>;
  asking: ComputedRef<boolean>;
  /** Resolves to whether it is fine to leave the form. */
  mayLeave: () => Promise<boolean>;
  /** The dialog's answer. */
  settle: (leave: boolean) => void;
}

function mayLeave(): Promise<boolean> {
  if (!dirty.value) return Promise.resolve(true);
  answer?.(false);
  asking.value = true;
  return new Promise((resolve) => {
    answer = resolve;
  });
}

function settle(leave: boolean): void {
  asking.value = false;
  if (leave) dirty.value = false;
  answer?.(leave);
  answer = null;
}

export function useUnsaved(): Unsaved {
  return { dirty, asking: computed(() => asking.value), mayLeave, settle };
}
