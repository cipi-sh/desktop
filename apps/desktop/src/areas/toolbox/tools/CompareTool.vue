<script setup lang="ts">
import { ArrowLeftRight } from "lucide-vue-next";
import { computed } from "vue";

import Section from "@/areas/servers/ui/Section.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { compare, type DiffLine } from "../lib/text";
import { counted, errorText } from "../lib/words";
import Editor from "../ui/Editor.vue";
import Panes from "../ui/Panes.vue";

const before = kept("compare.before", "");
const after = kept("compare.after", "");

const result = computed(() => {
  // With one side only, every line of it would be a change.
  if (!before.value || !after.value) return { lines: [] as DiffLine[], problem: null };
  try {
    return { lines: compare(before.value, after.value), problem: null };
  } catch (error) {
    return { lines: [] as DiffLine[], problem: errorText(error) };
  }
});
const many = (kind: DiffLine["kind"]): number => result.value.lines.filter((l) => l.kind === kind).length;
const added = computed(() => many("added"));
const removed = computed(() => many("removed"));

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

/** The first text goes before and the second after; a third starts again. */
function take(given: string): void {
  if (before.value && !after.value) after.value = given;
  else {
    before.value = given;
    after.value = "";
  }
}

function swap(): void {
  [before.value, after.value] = [after.value, before.value];
}

function example(): void {
  before.value = "APP_NAME=Shop\nAPP_ENV=local\nAPP_DEBUG=true\n\nDB_CONNECTION=mysql\nDB_HOST=127.0.0.1\n\nCACHE_STORE=database\nQUEUE_CONNECTION=sync";
  after.value = "APP_NAME=Shop\nAPP_ENV=production\nAPP_DEBUG=false\n\nDB_CONNECTION=mysql\nDB_HOST=127.0.0.1\n\nCACHE_STORE=redis\nQUEUE_CONNECTION=redis\nREDIS_HOST=127.0.0.1";
}

useTool("compare", { take, example, clear: () => void (before.value = after.value = ""), empty: () => !before.value && !after.value });
</script>

<template>
  <div class="space-y-5">
    <Panes short>
      <Editor v-model="before" label="Before" autofocus placeholder="Paste the first text" />
      <Editor v-model="after" label="After" placeholder="Paste the second text">
        <template #actions><Button variant="ghost" size="sm" class="h-6 gap-1.5 px-2 text-xs" :disabled="!before && !after" @click="swap"><ArrowLeftRight class="!size-3.5" /> Swap</Button></template>
      </Editor>
    </Panes>
    <InfoBanner v-if="result.problem" variant="destructive">{{ result.problem }}</InfoBanner>
    <p v-else-if="!result.lines.length" class="border border-dashed border-input px-4 py-3 text-[13px] text-muted-foreground" data-testid="waiting">{{ before || after ? "Paste the other text too, to see what changes between them." : "What was added and what was removed appears here, line by line." }}</p>
    <p v-else-if="!added && !removed" class="border bg-card px-4 py-3 text-[13px] font-medium">The two texts are the same.</p>
    <Section v-else title="What changes" flush>
      <template #actions>
        <span class="text-[13px] text-success">{{ counted(added, "line") }} added</span><span class="text-[13px] text-destructive">{{ counted(removed, "line") }} removed</span>
      </template>
      <div class="selectable overflow-x-auto py-2 font-mono text-[12.5px] leading-relaxed" data-testid="diff">
        <div class="w-max min-w-full">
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
      </div>
    </Section>
  </div>
</template>
