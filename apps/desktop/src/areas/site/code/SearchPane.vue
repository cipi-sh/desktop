<script setup lang="ts">
import { CaseSensitive, ChevronRight, ChevronsDown, Regex, Replace, ReplaceAll, WholeWord } from "lucide-vue-next";
import { computed, onMounted, reactive, ref, watch } from "vue";

import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { cn } from "@/lib/utils";

import { replaceInFiles, searchFiles, type SearchHit, type SearchQuery, type SearchResult } from "../api";
import FileIcon from "./FileIcon.vue";
import { baseName, folderOf } from "./paths";
import type { CodeStore } from "./useCode";

/** Looks for a text in every file of the site, and puts another in its place. */
const props = defineProps<{ store: CodeStore; start: string; replace?: boolean }>();

const toast = useToast();
const ask = reactive({ text: props.start, regex: false, case: false, word: false, only: "", everything: false });
const replacing = ref(props.replace);
const replacement = ref("");
const more = ref(false);
const found = ref<SearchResult | null>(null);
const folded = reactive(new Set<string>());
const busy = ref(false);
const error = ref("");
const field = ref<HTMLInputElement | null>(null);

const query = computed<SearchQuery>(() => ({
  text: ask.text,
  regex: ask.regex,
  case: ask.case,
  word: ask.word,
  only: ask.only.split(",").map((p) => p.trim()).filter(Boolean),
  everything: ask.everything,
}));

let turn = 0;
async function run(): Promise<void> {
  const mine = ++turn;
  error.value = "";
  if (ask.text.length < 2) {
    found.value = null;
    return;
  }
  busy.value = true;
  try {
    const result = await searchFiles(props.store.code.site, query.value);
    if (mine === turn) found.value = result;
  } catch (e) {
    if (mine === turn) error.value = (e as IpcError).message;
  } finally {
    if (mine === turn) busy.value = false;
  }
}
let timer: ReturnType<typeof setTimeout> | undefined;
watch(query, () => {
  clearTimeout(timer);
  timer = setTimeout(run, 250);
});
watch(() => props.start, (text) => text && (ask.text = text));
onMounted(() => {
  field.value?.focus();
  field.value?.select();
  if (ask.text) void run();
});

async function replace(files: string[]): Promise<void> {
  const unsaved = props.store.code.tabs.filter((t) => t.text !== t.saved && files.includes(t.path));
  if (unsaved.length) {
    toast.error("Save your changes first", `${baseName(unsaved[0]?.path ?? "")} has changes that are not saved.`);
    return;
  }
  try {
    const count = await replaceInFiles(props.store.code.site, query.value, replacement.value, files);
    toast.success(`Replaced ${count} ${count === 1 ? "time" : "times"} in ${files.length} ${files.length === 1 ? "file" : "files"}`);
    await Promise.all([run(), props.store.look()]);
  } catch (e) {
    toast.error("Couldn't replace everywhere", (e as IpcError).message);
  }
}
/** A line is shown once, with the first place the text is in. */
const lines = (hits: SearchHit[]): SearchHit[] => hits.filter((hit, i) => hits[i - 1]?.line !== hit.line);
const LEAD = 14;
function before(hit: SearchHit): string {
  const text = hit.text.slice(0, hit.at).trimStart();
  return text.length > LEAD ? `…${text.slice(-LEAD)}` : text;
}
const fold = (path: string): void => void (folded.has(path) ? folded.delete(path) : folded.add(path));
const toggles = [
  { key: "case", icon: CaseSensitive, label: "Match capital letters" },
  { key: "word", icon: WholeWord, label: "Whole words only" },
  { key: "regex", icon: Regex, label: "Regular expression" },
] as const;
const FIELD = "h-8 w-full min-w-0 border border-input bg-card px-2 text-[13px] outline-none focus:border-brand";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="search-pane">
    <div class="shrink-0 space-y-1.5 px-3 pb-2 pt-3">
      <div class="flex gap-1">
        <button type="button" class="grid h-8 w-5 shrink-0 place-items-center text-faint hover:text-foreground" :aria-expanded="replacing" aria-label="Replace" title="Replace" @click="replacing = !replacing">
          <ChevronRight class="size-3.5 transition-transform" :class="replacing && 'rotate-90'" />
        </button>
        <div class="relative min-w-0 flex-1">
          <input ref="field" v-model="ask.text" :class="cn(FIELD, 'pr-[76px]')" placeholder="Search in the files" aria-label="Search in the files" spellcheck="false" @keydown.enter="run" />
          <div class="absolute right-1 top-1 flex gap-0.5">
            <button v-for="t in toggles" :key="t.key" type="button" :class="cn('grid size-6 place-items-center text-faint hover:text-foreground', ask[t.key] && 'bg-selected text-brand')" :aria-pressed="ask[t.key]" :aria-label="t.label" :title="t.label" @click="ask[t.key] = !ask[t.key]">
              <component :is="t.icon" class="size-3.5" />
            </button>
          </div>
        </div>
      </div>
      <div v-if="replacing" class="flex gap-1 pl-6">
        <input v-model="replacement" :class="FIELD" placeholder="Replace with" aria-label="Replace with" spellcheck="false" />
        <button type="button" class="grid size-8 shrink-0 place-items-center border text-muted-foreground hover:bg-accent disabled:opacity-40" :disabled="!found?.hits || found.more" aria-label="Replace everywhere" title="Replace everywhere" @click="replace(found?.files.map((f) => f.path) ?? [])">
          <ReplaceAll class="size-3.5" />
        </button>
      </div>
      <div class="flex items-center gap-1 pl-6">
        <button type="button" class="flex items-center gap-1 text-xs text-faint hover:text-foreground" :aria-expanded="more" @click="more = !more"><ChevronsDown class="size-3" /> Where to look</button>
      </div>
      <div v-if="more" class="space-y-1.5 pl-6">
        <input v-model="ask.only" :class="FIELD" placeholder="Only in: app/, *.blade.php" aria-label="Only in these files" spellcheck="false" />
        <label class="flex items-center gap-2 text-xs text-muted-foreground"><input v-model="ask.everything" type="checkbox" class="accent-[hsl(var(--brand))]" /> Also in vendor, node_modules and what Git ignores</label>
      </div>
    </div>
    <p v-if="error" class="px-4 py-2 text-xs text-destructive" role="alert">{{ error }}</p>
    <p v-else-if="found" class="flex items-center gap-2 px-4 pb-2 text-xs text-faint" aria-live="polite">
      <Spinner v-if="busy" class="size-3" />
      {{ found.hits ? `${found.more ? "More than " : ""}${Math.min(found.hits, 2000).toLocaleString("en-US")} in ${found.files.length} files` : "Nothing found" }}
    </p>
    <p v-else class="px-4 py-2 text-xs leading-relaxed text-faint">{{ busy ? "Searching…" : "Write at least two letters. What Composer and npm installed is left out." }}</p>
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto pb-4">
      <div v-for="file in found?.files" :key="file.path" class="[contain-intrinsic-size:auto_80px] [content-visibility:auto]">
        <div class="group flex h-7 cursor-pointer items-center gap-1.5 px-3 text-[13px] hover:bg-accent/60" @click="fold(file.path)">
          <ChevronRight class="size-3 shrink-0 text-faint" :class="!folded.has(file.path) && 'rotate-90'" />
          <FileIcon :path="file.path" />
          <span class="truncate font-medium">{{ baseName(file.path) }}</span>
          <span class="min-w-0 flex-1 truncate text-xs text-faint">{{ folderOf(file.path) }}</span>
          <button v-if="replacing" type="button" class="hidden size-5 place-items-center text-muted-foreground hover:text-foreground group-hover:grid" aria-label="Replace in this file" title="Replace in this file" @click.stop="replace([file.path])"><Replace class="size-3.5" /></button>
          <span class="bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">{{ file.hits.length }}</span>
        </div>
        <template v-if="!folded.has(file.path)">
          <button
            v-for="hit in lines(file.hits)"
            :key="hit.line"
            type="button"
            class="block w-full truncate py-0.5 pl-9 pr-3 text-left font-mono text-[11.5px] leading-5 text-muted-foreground hover:bg-accent/60"
            :title="`Line ${hit.line}`"
            @click="store.open(file.path, { passing: true, line: hit.line, column: hit.column, length: hit.length })"
          >{{ before(hit) }}<mark class="bg-warning/30 text-foreground">{{ hit.text.slice(hit.at, hit.at + hit.length) }}</mark>{{ hit.text.slice(hit.at + hit.length, hit.at + hit.length + 120) }}</button>
        </template>
      </div>
    </div>
  </div>
</template>
