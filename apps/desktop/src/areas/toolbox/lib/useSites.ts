import { computed, onMounted, type ComputedRef } from "vue";

import { useDaemon } from "@/composables/useDaemon";
import { useResource } from "@/composables/useResource";
import { useTld } from "@/composables/useTld";
import { sitesAndParked } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { siteUrl } from "@/lib/siteUrl";

/** The sites of this computer and their addresses, if Cipi is running. */
export function useSites(): { sites: ComputedRef<SiteEntry[]>; tld: ComputedRef<string>; urlOf: (site: SiteEntry) => string } {
  const { report } = useDaemon();
  const { data, refresh } = useResource("sites", sitesAndParked, { immediate: false });
  onMounted(() => void refresh().catch(() => undefined));
  return { sites: computed(() => data.value?.sites ?? []), tld: useTld(), urlOf: (site) => siteUrl(site, report.value) };
}
