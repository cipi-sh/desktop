<script setup lang="ts">
import { computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Combobox from "@/components/ui/Combobox.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { isRange, RANGE_OPTIONS } from "@/lib/insights";
import { siteHost } from "@/lib/siteUrl";
import { cn } from "@/lib/utils";

import { inOrder, APP_NAMES } from "../lib/words";
import { useObserve } from "../useObserve";
import FaultsView from "./FaultsView.vue";
import LogsView from "./LogsView.vue";
import NowView from "./NowView.vue";
import QueuesView from "./QueuesView.vue";
import RequestsView from "./RequestsView.vue";
import ScheduleView from "./ScheduleView.vue";

/** How the sites are going, one or all of them, whatever they are made with. */
const SECTIONS = [
  { id: "now", name: "Now", view: NowView, ranged: true },
  { id: "requests", name: "Requests", view: RequestsView, ranged: true },
  { id: "exceptions", name: "Exceptions", view: FaultsView, ranged: true },
  { id: "logs", name: "Logs", view: LogsView, ranged: false },
  { id: "queues", name: "Queues", view: QueuesView, ranged: false },
  { id: "schedule", name: "Schedule", view: ScheduleView, ranged: false },
] as const;

const route = useRoute();
const router = useRouter();
const { site, range, apps, learnApps } = useObserve();
const { sites, tld, ready } = useSites();

const section = computed(() => SECTIONS.find((s) => s.id === route.params.section) ?? SECTIONS[0]);
const ordered = computed(() => inOrder(sites.value));
const ALL = "*";
const options = computed(() => [{ value: ALL, label: "All sites" }, ...ordered.value.map((s) => ({ value: s.name, label: s.name, sublabel: APP_NAMES[apps.value[s.name] ?? "other"] }))]);
const hostOf = (name: string): string => {
  const found = sites.value.find((s) => s.name.toLowerCase() === name.toLowerCase());
  return found ? siteHost(found, tld.value) : name;
};

watch(
  () => route.query.site,
  (asked) => void (typeof asked === "string" && (site.value = asked || null)),
  { immediate: true },
);
onMounted(() => {
  void ready.then(() => {
    // The one looked at the last time may not be here any more.
    if (site.value && sites.value.length && !sites.value.some((s) => s.name === site.value)) site.value = null;
  });
});
watch(() => sites.value.map((s) => s.name).join(), () => void learnApps().catch(() => undefined), { immediate: true });
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Observability" docs="/guide/observability">
      <template #actions>
        <div class="w-52" data-testid="observe-site"><Combobox :model-value="site ?? ALL" :options="options" aria-label="Which site" search-placeholder="Find a site" empty-text="No site is called that." @update:model-value="site = $event === ALL ? null : $event" /></div>
        <SegmentedControl v-if="section.ranged" :model-value="range" :options="RANGE_OPTIONS" variant="plain" aria-label="How far back" @update:model-value="isRange($event) && (range = $event)" />
      </template>
    </PageHeader>
    <nav class="flex h-12 shrink-0 items-end gap-7 border-b px-6" aria-label="Observability">
      <button v-for="s in SECTIONS" :key="s.id" type="button" :class="cn('-mb-px flex h-11 items-center border-b-2 text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring', section.id === s.id ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')" :aria-current="section.id === s.id ? 'page' : undefined" :data-section="s.id" @click="router.push(`/observe/${s.id}`)">{{ s.name }}</button>
    </nav>
    <component :is="section.view" :key="section.id" :sites="ordered" :host-of="hostOf" />
  </div>
</template>
