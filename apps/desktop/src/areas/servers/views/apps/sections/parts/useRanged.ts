import { computed, watch, type ComputedRef, type Ref } from "vue";

import type { ResourceHandle } from "@/composables/useResource";

import { toServerError, type ServerApi, type ServerError } from "../../../../api";
import { useServerData } from "../../../../useServer";

export interface Ranged<T> {
  from: ResourceHandle<{ of: string; value: T }>;
  value: ComputedRef<T | null>;
  /** What is shown is still of the period before: dim it. */
  stale: ComputedRef<boolean>;
  error: ComputedRef<ServerError | null>;
  refresh: () => Promise<void>;
}

/** Something read for a period. Another period keeps what is there, dimmed, until its own answer comes. */
export function useRanged<T>(name: string, period: Ref<string>, fetcher: (api: ServerApi, period: string) => Promise<T>): Ranged<T> {
  const from = useServerData<{ of: string; value: T }>(name, async (api) => {
    const of = period.value;
    return { of, value: await fetcher(api, of) };
  });
  watch(period, () => void from.refresh({ force: true }));
  return {
    from,
    value: computed(() => from.data.value?.value ?? null),
    stale: computed(() => from.data.value !== null && from.data.value.of !== period.value && !from.error.value),
    error: computed(() => (from.error.value ? toServerError(from.error.value) : null)),
    refresh: () => from.refresh({ force: true }),
  };
}
