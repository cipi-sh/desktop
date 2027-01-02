<script setup lang="ts">
import { Activity } from "lucide-vue-next";
import { computed } from "vue";

import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { insightsAcross } from "@/ipc/client";
import InsightsView from "@/views/InsightsView.vue";

import { slowQueries, slowRoutes } from "../lib/rank";
import Ranked from "../parts/Ranked.vue";
import SitesTable from "../parts/SitesTable.vue";
import { RANGE_WORDS, useObserve } from "../useObserve";
import { usePolled } from "../usePolled";

/** What the sites were asked for: all of them in a table, or one request by
 *  request. */
defineProps<{ hostOf: (site: string) => string }>();
const { site, range } = useObserve();
const across = usePolled(() => (site.value ? Promise.resolve(null) : insightsAcross(null, range.value)), 3000, () => [site.value, range.value]);
const a = computed(() => across.data.value);
</script>

<template>
  <InsightsView v-if="site" v-model:site="site" v-model:range="range" class="min-h-0 flex-1" />
  <EmptyState v-else-if="a && !a.sites.length" page :icon="Activity" title="No requests yet" :description="`Nobody opened a site in ${RANGE_WORDS[range]}. Open one in the browser and it shows up here.`" />
  <div v-else-if="!a" class="flex flex-1 items-center justify-center text-[13px] text-muted-foreground"><Spinner v-if="!across.problem.value" />{{ across.problem.value }}</div>
  <div v-else class="min-h-0 flex-1 overflow-y-auto" data-testid="observe-requests">
    <div class="mx-auto flex max-w-[1400px] flex-col gap-4 px-6 py-5">
      <SitesTable :rows="a.sites" :host-of="hostOf" @open="site = $event" />
      <div class="grid items-start gap-4 lg:grid-cols-2"><Ranked title="Slow pages" hint="One request in twenty takes longer" :rows="slowRoutes(a, 20, true)" none="No page was asked for yet." opens @open="site = $event.site" /><Ranked title="Queries that take the longest" hint="All together" :rows="slowQueries(a, 20, true)" none="No queries were seen. They are of PHP sites that talk to their database through PDO, as Laravel and Symfony do." opens @open="site = $event.site" /></div>
    </div>
  </div>
</template>
