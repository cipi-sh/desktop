<script setup lang="ts">
import { computed } from "vue";

import Select from "@/components/ui/Select.vue";
import type { SiteEntry } from "@/ipc/types";

/** The sites of this computer, to fill a field with. Nothing when there are
 *  none, or the local environment is off. */
const props = defineProps<{ sites: SiteEntry[] }>();
const emit = defineEmits<{ pick: [SiteEntry] }>();

const options = computed(() => [{ value: "", label: "Choose one of your sites" }, ...props.sites.map((s) => ({ value: s.name, label: s.name }))]);

function pick(name: string): void {
  const site = props.sites.find((s) => s.name === name);
  if (site) emit("pick", site);
}
</script>

<template>
  <Select v-if="sites.length" model-value="" :options="options" aria-label="One of your sites" class="h-7 w-52 shrink-0 bg-card text-[13px]" data-testid="site-picker" @update:model-value="pick" />
</template>
