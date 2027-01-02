/** What the whole area looks at: one site or all, and how far back. */
import { ref, watch, type Ref } from "vue";

import { rememberInsightsSite, storedInsightsRange, storeInsightsRange } from "@/composables/useInsights";
import type { InsightsRange } from "@/ipc/types";

import { appsOf, type App } from "./api";

const KEY = "cipi.observe.site";

const kept = (): string | null => {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
};

/** Null is every site. */
const site = ref<string | null>(kept());
const range = ref<InsightsRange>(storedInsightsRange());
const apps = ref<Record<string, App>>({});

watch(site, (name) => {
  try {
    if (name) localStorage.setItem(KEY, name);
    else localStorage.removeItem(KEY);
  } catch {
    // It is asked again the next time.
  }
  if (name) rememberInsightsSite(name);
}, { flush: "sync" });
watch(range, storeInsightsRange);

export const MILLIS: Record<InsightsRange, number> = { "5m": 5 * 60_000, "1h": 3_600_000, "24h": 86_400_000 };
export const RANGE_WORDS: Record<InsightsRange, string> = { "5m": "the last 5 minutes", "1h": "the last hour", "24h": "the last 24 hours" };

export function useObserve(): { site: Ref<string | null>; range: Ref<InsightsRange>; apps: Ref<Record<string, App>>; learnApps: () => Promise<void> } {
  return {
    site,
    range,
    apps,
    learnApps: async () => {
      apps.value = Object.fromEntries((await appsOf()).map((a) => [a.site, a.app]));
    },
  };
}
