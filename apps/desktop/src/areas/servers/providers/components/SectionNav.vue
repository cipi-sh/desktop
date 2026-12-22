<script setup lang="ts">
import { computed } from "vue";

import type { Section } from "../api";
import { iconOf } from "../lib/look";

/** The sections of a provider that has more than fit in a row of tabs. */
const props = defineProps<{ sections: readonly Section[]; current: string; label: string }>();
defineEmits<{ go: [string] }>();

const groups = computed(() => {
  const found = new Map<string, Section[]>();
  for (const section of props.sections) {
    const group = section.group ?? "";
    found.set(group, [...(found.get(group) ?? []), section]);
  }
  return [...found].map(([name, sections]) => ({ name, sections }));
});
</script>

<template>
  <nav class="scrollbar-slim w-44 shrink-0 overflow-y-auto border-r pb-8 lg:w-52" :aria-label="label">
    <div v-for="group in groups" :key="group.name" class="pt-3">
      <p v-if="group.name" class="eyebrow truncate px-5 pb-1.5 pt-1">{{ group.name }}</p>
      <button
        v-for="section in group.sections"
        :key="section.key"
        type="button"
        class="flex h-8 w-full items-center gap-2.5 border-l-[3px] pl-[17px] pr-3 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        :class="section.key === current ? 'border-live bg-selected font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'"
        :aria-current="section.key === current ? 'page' : undefined"
        @click="$emit('go', section.key)"
      >
        <component :is="iconOf(section.icon)" class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ section.label }}</span>
      </button>
    </div>
  </nav>
</template>
