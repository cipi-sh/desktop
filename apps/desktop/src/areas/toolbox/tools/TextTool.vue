<script setup lang="ts">
import { Undo2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";

import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { CASES, countText, LINES } from "../lib/text";
import { bytes, counted } from "../lib/words";
import CopyRows from "../ui/CopyRows.vue";
import Editor from "../ui/Editor.vue";

const text = kept("text.text", "");
const count = computed(() => countText(text.value));
const told = computed(() => [counted(count.value.characters, "character"), counted(count.value.words, "word"), counted(count.value.lines, "line"), bytes(count.value.bytes)].join(", "));

/** Each line on its own: a list of names becomes a list of columns. */
const byLine = (make: (text: string) => string): string => text.value.split(/\r?\n/).map((l) => (l.trim() ? make(l) : "")).join("\n");
const rows = computed(() => CASES.map((c) => ({ label: c.label, value: byLine(c.make) })).filter((r) => r.value.trim()));

/** How the text was before each of these, since the field has lost its own undo. */
const before = ref<string[]>([]);
function change(make: (text: string) => string): void {
  const made = make(text.value);
  if (made === text.value) return;
  before.value.push(text.value);
  text.value = made;
}
function undo(): void {
  const last = before.value.pop();
  if (last !== undefined) text.value = last;
}
function write(value: string): void {
  before.value = [];
  text.value = value;
}

useTool("text", { take: write, example: () => write("User profile photo\nShipping address (billing)\n2nd e-mail address\nUser profile photo"), clear: () => write(""), empty: () => !text.value });
</script>

<template>
  <div class="grid gap-5 lg:grid-cols-2">
    <div class="flex min-w-0 flex-col gap-3">
      <Editor :model-value="text" label="Text" class="min-h-72 flex-auto" autofocus placeholder="Write or paste one line, or many" @update:model-value="write">
        <template #actions><span v-if="text" class="truncate text-xs text-muted-foreground" data-testid="count">{{ told }}</span></template>
      </Editor>
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="mr-1 text-xs text-muted-foreground">Its lines</span>
        <Button v-for="l in LINES" :key="l.id" variant="outline" size="sm" class="h-7 bg-card px-2.5" :disabled="!text" :title="l.hint" @click="change(l.make)">{{ l.label }}</Button>
        <Button v-if="before.length" variant="ghost" size="sm" class="h-7 px-2.5" data-testid="undo" @click="undo"><Undo2 class="!size-3.5" /> Undo</Button>
      </div>
    </div>
    <div class="min-w-0">
      <p class="mb-1.5 flex h-6 items-center text-[13px] font-medium">Written as</p>
      <CopyRows v-if="rows.length" :rows="rows" label="The text in every case">
        <template #default="{ row }"><span class="line-clamp-3 whitespace-pre-line">{{ row.value }}</span></template>
      </CopyRows>
      <p v-else class="border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">camelCase, snake_case, a slug as Laravel makes it and the rest appear here, each to copy. With many lines, each line on its own.</p>
    </div>
  </div>
</template>
