import { computed, type WritableComputedRef } from "vue";
import { useRoute, useRouter } from "vue-router";

/** The open tab of a page, kept in its address (`?tab=…`): a link, the palette
 *  and the back button all reach it. The first one needs no address. */
export function useTab<T extends string>(tabs: readonly T[]): WritableComputedRef<T> {
  const route = useRoute();
  const router = useRouter();
  const first = tabs[0] as T;
  return computed({
    get: () => tabs.find((tab) => tab === route.query.tab) ?? first,
    set: (tab) => void router.replace({ query: { ...route.query, tab: tab === first ? undefined : tab } }),
  });
}
