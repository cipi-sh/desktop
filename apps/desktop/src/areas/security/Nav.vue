<script setup lang="ts">
import { LayoutDashboard } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import NavSearch from "@/areas/vault/components/NavSearch.vue";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { open, worst } from "./lib/summary";
import { useSecurity } from "./store";
import SeverityTag from "./ui/SeverityTag.vue";

/** The sites, each with how many problems it has and how bad the worst is. */
const { state } = useSecurity();
const { sites } = useSites();
const route = useRoute();
const words = ref("");
const rows = computed(() => sites.value.filter((s) => s.name.includes(words.value.trim().toLowerCase())).map((s) => ({ name: s.name, found: open(state.reports[s.name]) })));
</script>

<template>
  <NavPanel title="Security">
    <template v-if="sites.length > 8" #search><NavSearch v-model="words" placeholder="Find a site" label="Find a site" /></template>
    <NavGroup :items="[{ to: '/security', label: 'All the sites', icon: LayoutDashboard, exact: true }]" />
    <template v-if="rows.length">
      <p class="eyebrow px-5 pb-1.5 pt-5">Sites</p>
      <ul>
        <li v-for="r in rows" :key="r.name"><RouterLink :to="`/security/${r.name}`" class="flex h-9 items-center gap-2 border-l-[3px] border-transparent pl-[17px] pr-4 text-[13.5px] hover:bg-accent/60" :class="route.params.name === r.name ? '!border-live bg-selected font-medium' : 'text-muted-foreground'" :aria-current="route.params.name === r.name ? 'page' : undefined"><span class="min-w-0 flex-1 truncate">{{ r.name }}</span><Spinner v-if="state.running?.site === r.name" class="size-3.5 text-brand" /><SeverityTag v-else-if="r.found.length" :severity="worst(r.found)!" :count="r.found.length" /></RouterLink></li>
      </ul>
    </template>
  </NavPanel>
</template>
