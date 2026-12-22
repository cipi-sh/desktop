import { ref, shallowRef, type Ref, type ShallowRef } from "vue";

export interface Asking<T> {
  /** What the question is about. It stays when the window closes: the dialog
   *  closes itself before it says that the answer is yes. */
  about: ShallowRef<T | null>;
  open: Ref<boolean>;
  ask: (about: T) => void;
}

/** A question about one thing, for a `ConfirmDialog`. */
export function useAsking<T>(): Asking<T> {
  const about = shallowRef<T | null>(null) as ShallowRef<T | null>;
  const open = ref(false);
  return {
    about,
    open,
    ask(thing) {
      about.value = thing;
      open.value = true;
    },
  };
}
