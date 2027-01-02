<script setup lang="ts">
import { Check, CircleStop, X } from "lucide-vue-next";
import { nextTick, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import type { Run } from "../useRun";

/** What a command says, at the bottom of the page that started it. */
const props = defineProps<{ run: Run }>();
defineEmits<{ stop: []; close: [] }>();
const box = ref<HTMLElement | null>(null);
watch(
  () => props.run.lines.length,
  () => void nextTick(() => box.value?.scrollTo({ top: box.value.scrollHeight })),
);
</script>

<template>
  <section class="shrink-0 border-t bg-card" data-testid="run">
    <header class="flex h-10 items-center gap-2 px-4 text-[13px]">
      <Spinner v-if="run.state === 'running'" class="size-3.5 text-brand" /><Check v-else-if="run.state === 'done'" class="size-4 text-success" /><X v-else class="size-4 text-destructive" />
      <code class="min-w-0 truncate">{{ run.command }}</code><span class="shrink-0 text-muted-foreground">{{ run.site }}</span>
      <span class="ml-auto flex shrink-0 gap-1"><Button v-if="run.state === 'running'" variant="ghost" size="sm" class="h-7" @click="$emit('stop')"><CircleStop />Stop</Button><Button v-else variant="ghost" size="icon" class="size-7" aria-label="Close" title="Close" @click="$emit('close')"><X /></Button></span>
    </header>
    <pre ref="box" class="scrollbar-slim max-h-48 min-h-10 overflow-auto whitespace-pre-wrap px-4 pb-3 font-mono text-[12px] leading-relaxed">{{ run.lines.join("\n") || (run.state === "running" ? "…" : "It said nothing.") }}</pre>
  </section>
</template>
