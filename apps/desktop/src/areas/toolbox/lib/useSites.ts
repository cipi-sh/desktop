import { computed, onMounted, type ComputedRef } from "vue";

import { useDaemon } from "@/composables/useDaemon";
import { useResource } from "@/composables/useResource";
import { useTld } from "@/composables/useTld";
import { sitesAndParked } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { siteUrl } from "@/lib/siteUrl";

export interface Sites {
  sites: ComputedRef<SiteEntry[]>;
  tld: ComputedRef<string>;
  urlOf: (site: SiteEntry) => string;
  /** Settles once the sites are known, or cannot be. */
  ready: Promise<void>;
}

/** The sites of this computer and their addresses, if Cipi is running. */
export function useSites(): Sites {
  const { report } = useDaemon();
  const { data, refresh } = useResource("sites", sitesAndParked, { immediate: false });
  let settle: () => void = () => undefined;
  const ready = new Promise<void>((done) => (settle = done));
  onMounted(() => void refresh().catch(() => undefined).then(settle));
  return { sites: computed(() => data.value?.sites ?? []), tld: useTld(), urlOf: (site) => siteUrl(site, report.value), ready };
}
