<script setup lang="ts">
import { Bot, ChevronRight, Compass, FilePen, FilePlus2, FileText, Globe, Search, TerminalSquare, Wrench } from "lucide-vue-next";
import { computed, ref } from "vue";

import Spinner from "@/components/ui/Spinner.vue";
import { cn } from "@/lib/utils";

import DiffView from "../code/DiffView.vue";
import type { ToolItem } from "./items";

/** One thing the assistant did. */
const props = defineProps<{ item: ToolItem; open?: boolean }>();
const emit = defineEmits<{ file: [path: string] }>();

const ICONS = { read: FileText, edit: FilePen, write: FilePlus2, run: TerminalSquare, search: Search, web: Globe, agent: Bot, plan: Compass, other: Wrench };
const WORDS = { read: "Read", edit: "Edited", write: "Wrote", run: "Ran", search: "Searched", web: "Web", agent: "Sent", plan: "Plan", other: "" };
const DOING = { read: "Reading", edit: "Editing", write: "Writing", run: "Running", search: "Searching", web: "Web", agent: "Working", plan: "Plan", other: "" };

const shown = ref(props.open ?? false);
const more = computed(() => props.item.change !== null || props.item.output !== "" || (props.item.tool === "run" && props.item.title.length > 60));
const verb = computed(() => {
  if (props.item.state === "declined") return "Declined";
  return (props.item.state === "done" || props.item.state === "failed" ? WORDS : DOING)[props.item.tool];
});
const size = computed(() => {
  const change = props.item.change;
  if (!change) return null;
  const [before, after] = [change.before, change.after].map((t) => (t ? t.replace(/\n$/, "").split("\n") : []));
  const more = (a: string[] = [], b: string[] = []): number => {
    const rest = [...b];
    return a.filter((line) => {
      const at = rest.indexOf(line);
      if (at >= 0) rest.splice(at, 1);
      return at < 0;
    }).length;
  };
  return { added: more(after, before), removed: more(before, after) };
});
</script>

<template>
  <div class="min-w-0 border bg-card text-[12.5px]" :data-state="item.state" data-testid="tool-row">
    <div class="flex h-8 items-center gap-2 pl-2.5 pr-2" :class="more && 'cursor-pointer hover:bg-accent/50'" @click="more && (shown = !shown)">
      <Spinner v-if="item.state === 'running'" class="size-3.5 shrink-0" />
      <component :is="ICONS[item.tool]" v-else class="size-3.5 shrink-0" :class="item.state === 'failed' ? 'text-destructive' : item.state === 'waiting' ? 'text-warning' : 'text-faint'" aria-hidden="true" />
      <span v-if="verb" class="shrink-0 text-muted-foreground">{{ verb }}</span>
      <button
        v-if="item.path && item.path === item.title"
        type="button"
        class="min-w-0 truncate font-mono text-[12px] hover:underline"
        :title="`Open ${item.path}`"
        @click.stop="emit('file', item.path)"
      >{{ item.title }}</button>
      <span v-else class="min-w-0 truncate" :class="(item.tool === 'run' || item.tool === 'search') && 'font-mono text-[12px]'" :title="item.title">{{ item.title }}</span>
      <span v-if="item.detail && item.tool !== 'plan'" class="min-w-0 flex-1 truncate text-xs text-faint">{{ item.detail }}</span>
      <span class="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-faint">
        <span v-if="item.steps">{{ item.steps }} steps</span>
        <template v-if="size"><span v-if="size.added" class="text-success">+{{ size.added }}</span><span v-if="size.removed" class="text-destructive">−{{ size.removed }}</span></template>
        <span v-if="item.state === 'failed'" class="text-destructive">failed</span>
        <ChevronRight v-if="more" :class="cn('size-3.5 transition-transform', shown && 'rotate-90')" aria-hidden="true" />
      </span>
    </div>
    <div v-if="shown" class="border-t">
      <pre v-if="item.tool === 'run'" class="select-text whitespace-pre-wrap break-words bg-muted/60 px-3 py-2 font-mono text-[11.5px] leading-relaxed">$ {{ item.title }}</pre>
      <DiffView v-if="item.change" small :path="item.path ?? ''" :before="item.change.before" :after="item.change.after" />
      <pre v-if="item.output && !(item.change && item.state === 'done')" class="scrollbar-slim max-h-60 select-text overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[11.5px] leading-relaxed text-muted-foreground">{{ item.output }}</pre>
    </div>
  </div>
</template>
