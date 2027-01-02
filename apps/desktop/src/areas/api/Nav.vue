<script setup lang="ts">
import { Braces, Compass, Download, Plus, Send } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { useRouter } from "vue-router";

import NavSearch from "@/areas/vault/components/NavSearch.vue";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { newCollection, requestsOf, titleOf } from "./lib/model";
import { dialogs, query, renaming, unfold, wanted } from "./state";
import { useApi } from "./store";
import TreeRow from "./ui/TreeRow.vue";

/** The collections, and the requests tried once. */
const api = useApi();
const router = useRouter();

const words = computed(() => query.value.trim().toLowerCase());
const collections = computed(() =>
  api.workspace.collections.filter((c) => !words.value || c.name.toLowerCase().includes(words.value) || [...requestsOf(c.items)].some((r) => `${r.method} ${titleOf(r)} ${r.url}`.toLowerCase().includes(words.value))),
);
const loose = computed(() => api.workspace.loose.filter((r) => `${r.method} ${titleOf(r)} ${r.url}`.toLowerCase().includes(words.value)));

function createRequest(): void {
  void router.push(`/api/r/${api.addRequest(null).id}`);
}
function createCollection(): void {
  const made = api.addCollection(newCollection("New collection"));
  unfold(made.id, true);
  void router.push(`/api/c/${made.id}?tab=settings`);
  renaming.value = made.id;
}
const search = ref<InstanceType<typeof NavSearch> | null>(null);
watch(wanted, () => void nextTick(() => search.value?.focus()));
</script>

<template>
  <NavPanel title="API" wide>
    <template #header-end>
      <DropdownMenu>
        <DropdownMenuTrigger as-child><Button variant="ghost" size="icon" class="-mr-2 size-8 text-muted-foreground" aria-label="Add" title="Add" data-testid="api-add"><Plus /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-60">
          <DropdownMenuItem @select="createRequest"><Send class="size-4" />New request</DropdownMenuItem>
          <DropdownMenuItem @select="createCollection"><Braces class="size-4" />New collection</DropdownMenuItem>
          <DropdownMenuItem @select="dialogs.bring = ''"><Download class="size-4" />Import OpenAPI, Postman, cURL</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>
    <template #search><NavSearch ref="search" v-model="query" placeholder="Find a request" label="Find a request" @enter="loose[0] && router.push(`/api/r/${loose[0].id}`)" /></template>

    <NavGroup v-if="!words" :items="[{ to: '/api', label: 'Find an API', icon: Compass, exact: true }]" />
    <ul v-if="collections.length" role="tree" aria-label="Collections" class="pt-2"><TreeRow v-for="c in collections" :key="c.id" :item="c" :depth="0" :words="words" /></ul>
    <template v-if="loose.length">
      <p class="eyebrow px-5 pb-1.5 pt-5">Not in a collection</p>
      <ul role="tree" aria-label="Requests in no collection"><TreeRow v-for="r in loose" :key="r.id" :item="r" :depth="0" :words="''" /></ul>
    </template>
    <p v-if="words && !collections.length && !loose.length" class="px-5 pt-4 text-[13px] text-muted-foreground">No request has these words.</p>
  </NavPanel>
</template>
