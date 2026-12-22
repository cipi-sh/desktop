import { computed, ref, watch, type ComputedRef, type Ref } from "vue";

export interface Edited<T> {
  draft: Ref<T>;
  dirty: ComputedRef<boolean>;
  discard: () => void;
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Fields over something the server has. They follow what it says until one of
 *  them is changed; from then on, the change stays until saved or discarded. */
export function useEdited<T>(source: () => T): Edited<T> {
  const draft = ref(copy(source())) as Ref<T>;
  const said = computed(() => JSON.stringify(source()));
  const dirty = computed(() => JSON.stringify(draft.value) !== said.value);
  const discard = (): void => {
    draft.value = copy(source());
  };
  watch(said, (_, before) => {
    if (JSON.stringify(draft.value) === before) discard();
  });
  return { draft, dirty, discard };
}
