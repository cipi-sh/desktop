<script setup lang="ts">
import { computed } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { kept } from "../lib/kept";
import { compare, type DiffLine } from "../lib/text";
import { counted, errorText } from "../lib/words";

const before = kept("compare.before", "");
const after = kept("compare.after", "");

const result = computed(() => {
  if (!before.value && !after.value) return { lines: [] as DiffLine[], problem: null };
  try {
    return { lines: compare(before.value, after.value), problem: null };
  } catch (error) {
    return { lines: [] as DiffLine[], problem: errorText(error) };
  }
});
const changed = computed(() => result.value.lines.filter((l) => l.kind !== "same"));

/** The lines around a change, and a gap where many are the same. */
const shown = computed(() => {
  const { lines } = result.value;
  const near = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.kind !== "same") for (let k = Math.max(0, i - 3); k <= Math.min(lines.length - 1, i + 3); k++) near[k] = true;
  });
  const out: { key: number; line: DiffLine | null; skipped: number }[] = [];
  lines.forEach((line, i) => {
    const previous = out[out.length - 1];
    if (near[i]) out.push({ key: i, line, skipped: 0 });
    else if (previous && !previous.line) previous.skipped++;
    else out.push({ key: i, line: null, skipped: 1 });
  });
  return out;
});
const SIGN = { same: " ", added: "+", removed: "-" } as const;
</script>

<template>
  <div class="space-y-5">
    <div class="grid gap-5 lg:grid-cols-2">
      <Field v-slot="{ id }" label="Before"><TextArea :id="id" class="bg-card" v-model="before" mono :rows="12" autofocus /></Field>
      <Field v-slot="{ id }" label="After"><TextArea :id="id" class="bg-card" v-model="after" mono :rows="12" /></Field>
    </div>
    <InfoBanner v-if="result.problem" variant="destructive">{{ result.problem }}</InfoBanner>
    <p v-else-if="result.lines.length && !changed.length" class="text-[13px]">The two texts are the same.</p>
    <Section v-else-if="changed.length" :title="counted(changed.length, 'line changes', 'lines change')" flush>
      <div class="selectable overflow-x-auto py-2 font-mono text-[12.5px] leading-relaxed" data-testid="diff">
        <template v-for="row in shown" :key="row.key">
          <p v-if="!row.line" class="px-4 py-1 text-faint">{{ counted(row.skipped, "line is the same", "lines are the same") }}</p>
          <div v-else class="flex whitespace-pre" :class="{ 'bg-live/10': row.line.kind === 'added', 'bg-destructive/10': row.line.kind === 'removed' }">
            <span class="w-10 shrink-0 select-none pr-2 text-right text-faint">{{ row.line.before }}</span>
            <span class="w-10 shrink-0 select-none pr-2 text-right text-faint">{{ row.line.after }}</span>
            <span class="w-5 shrink-0 select-none text-muted-foreground">{{ SIGN[row.line.kind] }}</span>
            <span class="pr-4">{{ row.line.text }}</span>
          </div>
        </template>
      </div>
    </Section>
  </div>
</template>
