<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from "vue";

import { isMac } from "@/lib/shortcuts/platform";

import { COMMANDS, shown, type CodeCommand, type QuickMode } from "./commands";
import type { OutlineLine, Spot } from "./engineApi";
import FileIcon from "./FileIcon.vue";
import { find, lineIn, rank } from "./fuzzy";
import KindIcon from "./KindIcon.vue";
import { baseName, folderOf } from "./paths";
import type { CodeStore } from "./useCode";
import type { Engine } from "./useEngine";

/** One field that goes anywhere: to a file by a few letters of its name, and
 *  with a sign before them to a class of the site, to something in this file,
 *  to a line or to a command. */
const props = defineProps<{ open: boolean; mode: QuickMode; store: CodeStore; engine: Engine; lines: OutlineLine[]; can: (command: CodeCommand) => boolean }>();
const emit = defineEmits<{ "update:open": [boolean]; run: [CodeCommand] }>();

interface Row {
  key: string;
  title: string;
  hint: string;
  path?: string;
  spot?: Spot;
  command?: CodeCommand;
  line?: number;
}

const mac = isMac();
const query = ref("");
const at = ref(0);
const field = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
const symbols = shallowRef<Spot[]>([]);
const looking = ref(false);

const mode = computed<QuickMode>(() => (/^[@#:>]/.exec(query.value)?.[0] ?? "") as QuickMode);
const asked = computed(() => query.value.slice(mode.value.length).trim());

let turn = 0;
watch([() => props.open, mode, asked], async ([open, now, text]) => {
  const mine = (turn += 1);
  looking.value = false;
  if (!open || now !== "#") return;
  looking.value = true;
  // A letter typed while the last one is answered makes that answer old.
  await new Promise((done) => setTimeout(done, 80));
  if (mine !== turn) return;
  const found = await props.engine.symbols(text).catch(() => []);
  if (mine !== turn) return;
  symbols.value = found;
  looking.value = false;
});

const rows = computed<Row[]>(() => {
  if (!props.open) return [];
  const wanted = asked.value;
  switch (mode.value) {
    case ">":
      return rank(COMMANDS.filter(props.can), wanted, (c) => c.title).map((command) => ({ key: command.id, title: command.title, hint: command.group, command }));
    case "@":
      return rank(props.lines, wanted, (l) => l.name).map((spot) => ({ key: `${spot.line}-${spot.column}-${spot.name}`, title: spot.name, hint: spot.inside, spot }));
    case "#":
      return symbols.value.map((spot) => ({ key: `${spot.path}-${spot.line}-${spot.column}`, title: spot.name, hint: [spot.inside, spot.path].filter(Boolean).join("  "), spot }));
    case ":": {
      const line = Number(wanted);
      return line > 0 && props.store.code.active ? [{ key: "line", title: `Go to line ${line}`, hint: baseName(props.store.code.active), line }] : [];
    }
    default:
      return find(props.store.code.paths, query.value, props.store.code.recent).map((path) => ({ key: path, title: baseName(path), hint: folderOf(path), path }));
  }
});
const nothing = computed(() => {
  if (looking.value) return "Looking…";
  if (mode.value === ":") return props.store.code.active ? "Write the number of a line." : "No file is open.";
  if (mode.value === "@") return props.lines.length ? "Nothing in this file is called that." : "Nothing is defined in this file.";
  if (mode.value === "#") return asked.value ? "Nothing in this site is called that." : "Write the name of a class, a method or a function.";
  return mode.value === ">" ? "No command answers to that." : "No file answers to that.";
});
const LABELS: Record<QuickMode, string> = { "": "File to go to", "#": "Class, method or function to go to", "@": "What to go to in this file", ":": "Line to go to", ">": "Command to run" };

watch(
  () => [props.open, props.mode] as const,
  async ([open, now]) => {
    if (!open) return;
    query.value = now;
    at.value = 0;
    await nextTick();
    field.value?.focus();
    await props.store.readPaths().catch(() => {});
  },
);
watch(query, () => (at.value = 0));

function choose(row: Row | undefined): void {
  if (!row) return;
  emit("update:open", false);
  if (row.command) emit("run", row.command);
  else if (row.spot) void props.engine.go(row.spot);
  else if (row.line) void props.engine.go({ path: props.store.code.active ?? "", line: row.line });
  else if (row.path) void props.engine.go({ path: row.path, line: lineIn(query.value) ?? undefined });
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") emit("update:open", false);
  else if (event.key === "Enter") choose(rows.value[at.value]);
  else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const count = rows.value.length || 1;
    at.value = (at.value + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
    void nextTick(() => list.value?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }));
  } else return;
  event.preventDefault();
}
const MODES: { sign: QuickMode; title: string }[] = [
  { sign: "#", title: "in the site" },
  { sign: "@", title: "in this file" },
  { sign: ":", title: "line" },
  { sign: ">", title: "commands" },
];
function change(sign: QuickMode): void {
  query.value = sign + asked.value;
  field.value?.focus();
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50 flex justify-center bg-black/30 pt-[12vh]" @mousedown.self="emit('update:open', false)">
      <div role="dialog" aria-modal="true" :aria-label="LABELS[mode]" class="flex h-fit max-h-[60vh] w-[640px] max-w-[92vw] flex-col border bg-popover shadow-lg" data-testid="quick-open" @keydown="onKeydown">
        <input ref="field" v-model="query" class="h-12 shrink-0 border-b bg-transparent px-4 text-[15px] outline-none" placeholder="Go to a file. Add :20 for a line" :aria-label="LABELS[mode]" spellcheck="false" />
        <div ref="list" role="listbox" class="scrollbar-slim min-h-0 overflow-y-auto py-1.5">
          <button v-for="(row, i) in rows" :key="row.key" type="button" role="option" :aria-selected="i === at" class="flex h-8 w-full items-center gap-2 px-4 text-left text-[13px] aria-selected:bg-selected" @mousemove="at = i" @click="choose(row)">
            <FileIcon v-if="row.path" :path="row.path" /><KindIcon v-else-if="row.spot" :kind="row.spot.kind" />
            <span class="shrink-0">{{ row.title }}</span>
            <span v-if="row.command" class="ml-auto flex shrink-0 items-center gap-3 text-xs text-faint">{{ row.hint }}<kbd v-if="shown(row.command.id, mac)" class="min-w-14 text-right font-mono text-muted-foreground">{{ shown(row.command.id, mac) }}</kbd></span>
            <span v-else class="min-w-0 truncate text-xs text-faint">{{ row.hint }}</span>
          </button>
          <p v-if="!rows.length" class="px-4 py-3 text-[13px] text-muted-foreground">{{ nothing }}</p>
        </div>
        <div class="flex shrink-0 items-center gap-1 border-t bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
          <button v-for="m in MODES" :key="m.sign" type="button" class="flex items-center gap-1.5 px-1.5 py-0.5 hover:bg-accent hover:text-foreground aria-pressed:text-foreground" :aria-pressed="mode === m.sign" @click="change(m.sign)"><kbd class="font-mono">{{ m.sign }}</kbd>{{ m.title }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
