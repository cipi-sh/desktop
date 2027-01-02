<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronRight, X } from "lucide-vue-next";
import { computed, nextTick, reactive, ref, watch } from "vue";

import Spinner from "@/components/ui/Spinner.vue";

import BranchRows from "./BranchRows.vue";
import type { OutlineLine, Spot, Use } from "./engineApi";
import FileIcon from "./FileIcon.vue";
import KindIcon from "./KindIcon.vue";
import { baseName, folderOf } from "./paths";
import SpotRow from "./SpotRow.vue";
import type { Answer } from "./useEngine";

/** What is known of the code: what the file in front defines, or the answer to
 *  a question about a name. */
const props = defineProps<{ lines: OutlineLine[]; inside: OutlineLine[]; answer: Answer | null; path: string | null; reads: boolean }>();
const emit = defineEmits<{ go: [Spot]; close: [] }>();

const query = ref("");
const folded = reactive(new Set<string>());
const list = ref<HTMLElement | null>(null);
watch(() => props.answer, () => folded.clear());

const shownLines = computed(() => {
  const wanted = query.value.trim().toLowerCase();
  return wanted ? props.lines.filter((l) => l.name.toLowerCase().includes(wanted)) : props.lines;
});
const now = computed(() => props.inside[props.inside.length - 1]);
watch(now, async () => {
  await nextTick();
  list.value?.querySelector("[aria-current=true]")?.scrollIntoView?.({ block: "nearest" });
});

const HOW = { defined: "defined here", again: "written again", imported: "import", used: "" } as const;
/** The uses by file, the ones that are sure before. */
const files = computed(() => {
  const uses = props.answer?.kind === "usages" ? (props.answer.uses?.uses ?? []) : [];
  const group = (all: Use[]): { path: string; uses: Use[] }[] => {
    const by = new Map<string, Use[]>();
    for (const use of all) by.set(use.path, [...(by.get(use.path) ?? []), use]);
    return [...by].map(([path, uses]) => ({ path, uses }));
  };
  return { sure: group(uses.filter((u) => u.sure)), maybe: group(uses.filter((u) => !u.sure)), count: uses.filter((u) => u.sure && u.how !== "defined").length };
});
const fold = (path: string): void => void (folded.has(path) ? folded.delete(path) : folded.add(path));
</script>

<template>
  <div class="flex min-h-0 flex-col" data-testid="code-pane">
    <template v-if="answer">
      <div class="flex h-9 shrink-0 items-center gap-2 border-b pl-3 pr-1.5 text-[13px]">
        <span class="min-w-0 flex-1 truncate">
          <template v-if="answer.loading">Looking…</template>
          <template v-else-if="answer.kind === 'usages'"><b class="font-semibold">{{ answer.name }}</b> is used {{ files.count }} {{ files.count === 1 ? "time" : "times" }}</template>
          <template v-else-if="answer.kind === 'hierarchy'">Hierarchy of <b class="font-semibold">{{ answer.name }}</b></template>
          <template v-else>{{ answer.title }}</template>
        </span>
        <button type="button" class="grid size-6 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Back to what is in this file" title="Back to what is in this file" @click="emit('close')"><X class="size-3.5" /></button>
      </div>
      <p v-if="answer.loading" class="flex items-center gap-2 px-3 py-3 text-[13px] text-muted-foreground"><Spinner class="size-3.5" />Reading the code</p>
      <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto pb-3 pt-1">
        <template v-if="answer.kind === 'usages'">
          <p v-if="!files.sure.length && !files.maybe.length" class="px-3 py-2 text-[13px] text-muted-foreground">{{ answer.uses ? "Nobody uses it in this site." : "There is no name here to look for." }}</p>
          <template v-for="(part, i) in [files.sure, files.maybe]" :key="i">
            <p v-if="i && part.length" class="px-3 pb-1 pt-3 text-xs text-faint">With the same name, and nobody says what they are asked to</p>
            <section v-for="file in part" :key="file.path">
              <button type="button" class="flex h-7 w-full items-center gap-1.5 px-2 text-left text-[13px] hover:bg-accent/60" :aria-expanded="!folded.has(file.path)" :title="file.path" @click="fold(file.path)">
                <ChevronRight class="size-3 shrink-0 text-faint transition-transform" :class="!folded.has(file.path) && 'rotate-90'" /><FileIcon :path="file.path" /><span class="shrink-0">{{ baseName(file.path) }}</span><span class="min-w-0 flex-1 truncate text-left text-xs text-faint [direction:rtl]"><bdi>{{ folderOf(file.path) }}</bdi></span><span class="text-xs text-faint">{{ file.uses.length }}</span>
              </button>
              <template v-if="!folded.has(file.path)">
                <button v-for="use in file.uses" :key="`${use.line}-${use.column}`" type="button" class="flex h-6 w-full items-center gap-2 pl-5 pr-3 text-left hover:bg-accent/60" :title="use.inside ? `In ${use.inside}` : ''" @click="emit('go', use)">
                  <SpotRow :spot="use" :maybe="!use.sure" number /><span v-if="HOW[use.how]" class="ml-auto shrink-0 text-[11px] text-faint">{{ HOW[use.how] }}</span>
                </button>
              </template>
            </section>
          </template>
        </template>
        <template v-else-if="answer.kind === 'hierarchy'">
          <p v-if="!answer.tree" class="px-3 py-2 text-[13px] text-muted-foreground">There is no class here.</p>
          <template v-else>
            <p class="px-3 pb-0.5 pt-1.5 text-xs text-faint">It comes from</p>
            <BranchRows v-if="answer.tree.above.length" :all="answer.tree.above" @go="emit('go', $event)" />
            <p v-else class="px-3 py-1 text-[13px] text-muted-foreground">Nothing</p>
            <div class="my-1.5 border-y bg-selected/60"><BranchRows :all="[{ ...answer.tree.me, more: [] }]" @go="emit('go', $event)" /></div>
            <p class="px-3 pb-0.5 pt-1 text-xs text-faint">What comes from it</p>
            <BranchRows v-if="answer.tree.below.length" :all="answer.tree.below" @go="emit('go', $event)" />
            <p v-else class="px-3 py-1 text-[13px] text-muted-foreground">Nothing</p>
          </template>
        </template>
        <template v-else>
          <button v-for="spot in answer.spots" :key="`${spot.path}-${spot.line}-${spot.column}`" type="button" class="block w-full px-3 py-1.5 text-left hover:bg-accent/60" :title="spot.path" @click="emit('go', spot)">
            <span class="flex items-center gap-1.5 text-[13px]"><KindIcon :kind="spot.kind" /><span class="truncate">{{ spot.inside ? `${spot.inside}` : spot.name }}</span></span>
            <span class="block truncate pl-5 text-xs text-faint">{{ spot.path }}:{{ spot.line }}</span>
          </button>
        </template>
      </div>
    </template>

    <template v-else>
      <div class="shrink-0 border-b p-2"><input v-model="query" class="h-7 w-full border bg-card px-2 text-[13px] outline-none focus:border-ring" placeholder="Filter" aria-label="Filter what is in this file" spellcheck="false" /></div>
      <p v-if="!path" class="px-3 py-3 text-[13px] text-muted-foreground">Open a file to see what is in it.</p>
      <p v-else-if="!reads" class="px-3 py-3 text-[13px] text-muted-foreground">This language has no list. PHP, Blade, JavaScript, TypeScript, Vue, Rust, Go, Python, Ruby and Java do.</p>
      <p v-else-if="!shownLines.length" class="px-3 py-3 text-[13px] text-muted-foreground">{{ query ? "Nothing here is called that." : "Nothing is defined here." }}</p>
      <div v-else ref="list" class="scrollbar-slim min-h-0 flex-1 overflow-y-auto py-1" data-testid="outline">
        <button
          v-for="line in shownLines"
          :key="`${line.line}-${line.column}-${line.name}`"
          type="button"
          class="flex h-7 w-full items-center gap-1.5 pr-3 text-left text-[13px] hover:bg-accent/60 aria-[current=true]:bg-selected"
          :style="{ paddingLeft: `${12 + (query ? 0 : line.depth) * 14}px` }"
          :aria-current="line === now"
          :title="line.says"
          @click="emit('go', line)"
        >
          <KindIcon :kind="line.kind" /><span class="min-w-0 truncate">{{ line.name }}</span>
          <ArrowUp v-if="line.above" class="ml-auto size-3 shrink-0 text-success" aria-label="Asked by what it comes from" /><ArrowDown v-if="line.below" class="size-3 shrink-0 text-info" :class="!line.above && 'ml-auto'" :aria-label="`${line.below} write it again`" />
        </button>
      </div>
    </template>
  </div>
</template>
