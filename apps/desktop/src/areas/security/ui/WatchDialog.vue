<script setup lang="ts">
import { computed } from "vue";

import DialogFrame from "@/components/ui/DialogFrame.vue";
import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Switch from "@/components/ui/Switch.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { toastOnError } from "@/lib/toastActions";

import type { Watch } from "../backend";
import { useSecurity } from "../store";

/** How often, for which sites, and when to tell. Each change is kept at once. */
const props = defineProps<{ open: boolean; sites: string[] }>();
const emit = defineEmits<{ "update:open": [open: boolean] }>();
const { state, change } = useSecurity();

const EVERY = [{ value: "1", label: "Hour" }, { value: "6", label: "6 hours" }, { value: "24", label: "Day" }, { value: "168", label: "Week" }];
const keep = (more: Partial<Watch>): void => void toastOnError("Couldn't keep it", () => change(more));
const SWITCHES = computed(() => [
  { key: "on" as const, title: "Look after the sites", text: "In the background, one site at a time, for as long as Cipi is open. Also with the window closed." },
  { key: "changes" as const, title: "Look again when something changes", text: "The packages, the settings, the plugins, or a new commit." },
  { key: "tell" as const, title: "Tell me of what is new", text: "With a notification, and only for what is worth it: critical and high." },
]);
const watched = (site: string): boolean => !state.watch.skip.includes(site);
const set = (site: string, on: boolean): void => keep({ skip: on ? state.watch.skip.filter((s) => s !== site) : [...state.watch.skip, site] });
const all = computed(() => props.sites.every(watched));
</script>

<template>
  <DialogFrame :open="open" title="How your sites are looked after" @update:open="emit('update:open', $event)">
    <div class="flex flex-col gap-6">
      <ul class="divide-y" :class="CARD">
        <li v-for="s in SWITCHES" :key="s.key" class="flex items-center gap-4 px-4 py-3"><div class="min-w-0 flex-1"><p class="text-[14px] font-medium">{{ s.title }}</p><p class="text-[13px] text-muted-foreground">{{ s.text }}</p></div><Switch :model-value="state.watch[s.key]" :aria-label="s.title" :disabled="s.key !== 'on' && !state.watch.on" :data-testid="`watch-${s.key}`" @update:model-value="keep({ [s.key]: $event })" /></li>
        <li class="flex items-center gap-4 px-4 py-3"><p class="min-w-0 flex-1 text-[14px] font-medium">Look at each site every</p><SegmentedControl :model-value="String(state.watch.every)" :options="EVERY" :disabled="!state.watch.on" aria-label="How often" @update:model-value="keep({ every: Number($event) })" /></li>
      </ul>
      <section v-if="sites.length">
        <div class="mb-2 flex h-6 items-center"><h3 class="flex-1" :class="SECTION_LABEL">Sites</h3><button v-if="!all" type="button" class="text-[13px] text-brand hover:underline" @click="keep({ skip: [] })">All of them</button></div>
        <ul class="scrollbar-slim max-h-52 divide-y overflow-y-auto" :class="CARD"><li v-for="s in sites" :key="s" class="flex items-center gap-4 px-4 py-2"><span class="min-w-0 flex-1 truncate text-[13.5px]">{{ s }}</span><Switch :model-value="watched(s)" :aria-label="s" @update:model-value="set(s, $event)" /></li></ul>
      </section>
      <p class="text-[13px] leading-relaxed text-muted-foreground">The code stays on this computer. The names and versions of packages are asked of osv.dev, Packagist, php.net and endoflife.date, and those of plugins and themes of WordPress.org. Packages from a private place are not named to osv.dev.</p>
    </div>
    <template #footer><Button @click="emit('update:open', false)">Done</Button></template>
  </DialogFrame>
</template>
