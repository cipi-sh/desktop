<script setup lang="ts">
import { computed } from "vue";

import type { SiteEntry } from "@/ipc/types";

import SitePicker from "./SitePicker.vue";

/** One click instead of typing: what was asked a moment ago, and the sites of
 *  this computer. Many sites are a list to open, a few are in sight. */
const props = withDefaults(defineProps<{ recent: readonly string[]; current?: string; sites?: readonly SiteEntry[]; most?: number }>(), { sites: () => [], most: 6 });
const emit = defineEmits<{ pick: [string]; site: [SiteEntry] }>();

/** The one that is in the field needs no button. */
const before = computed(() => props.recent.filter((value) => value !== props.current?.trim()));
const few = computed(() => props.sites.length <= props.most);
const short = (value: string): string => value.replace(/^https?:\/\//, "").replace(/\/$/, "");
</script>

<template>
  <div v-if="before.length || sites.length" class="flex flex-wrap items-center gap-x-5 gap-y-2">
    <div v-if="before.length" class="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Checked before" data-testid="recent-picks">
      <span class="mr-1 text-xs text-muted-foreground">Recent</span>
      <button v-for="value in before" :key="value" type="button" class="h-7 max-w-64 truncate border bg-card px-2.5 font-mono text-[12px] transition-colors hover:border-brand/60 hover:bg-selected" :title="`Check ${value} again`" @click="emit('pick', value)">{{ short(value) }}</button>
    </div>
    <div v-if="sites.length" class="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Your sites">
      <template v-if="few">
        <span class="mr-1 text-xs text-muted-foreground">Your sites</span>
        <button v-for="site in sites" :key="site.name" type="button" class="h-7 max-w-64 truncate border bg-card px-2.5 font-mono text-[12px] transition-colors hover:border-brand/60 hover:bg-selected" data-testid="site-chip" @click="emit('site', site)">{{ site.name }}</button>
      </template>
      <SitePicker v-else :sites="[...sites]" @pick="(s) => emit('site', s)" />
    </div>
  </div>
</template>
