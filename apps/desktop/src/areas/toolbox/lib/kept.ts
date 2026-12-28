import { ref, type Ref } from "vue";

const values = new Map<string, Ref<unknown>>();

/** What was typed in a tool, while the window is open: one goes to look at
 *  something else and comes back. Never for a password or a secret. */
export function kept<T>(key: string, initial: T): Ref<T> {
  const known = values.get(key);
  if (known) return known as Ref<T>;
  const made = ref(initial) as Ref<T>;
  values.set(key, made as Ref<unknown>);
  return made;
}

/** For the specs. */
export const forgetAll = (): void => values.clear();
