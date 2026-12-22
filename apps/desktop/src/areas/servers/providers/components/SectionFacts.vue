<script setup lang="ts">
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Section from "../../ui/Section.vue";
import type { Block } from "../api";

/** A section that is no list: facts, in a card for each subject. */
defineProps<{ blocks: readonly Block[] }>();
</script>

<template>
  <div class="grid gap-x-6 gap-y-7 lg:grid-cols-2">
    <Section v-for="block in blocks" :key="block.title" :title="block.title" class="min-w-0">
      <p v-if="block.lines === null" class="selectable whitespace-pre-wrap break-words text-[13px]">{{ block.text || "Nothing here." }}</p>
      <p v-else-if="!block.lines.length" class="text-[13px] text-muted-foreground">Nothing here.</p>
      <Details v-else-if="block.lines.every((line) => line.label !== '')">
        <DetailRow v-for="line in block.lines" :key="line.label" :label="line.label" :value="line.value" />
      </Details>
      <ul v-else class="selectable space-y-1.5 text-[13px]">
        <li v-for="(line, i) in block.lines" :key="i" class="break-words">{{ line.label ? `${line.label}: ${line.value}` : line.value }}</li>
      </ul>
    </Section>
  </div>
</template>
