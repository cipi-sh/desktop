<script setup lang="ts">
import { ChevronDown, History, Play, Save, Square } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Select from "@/components/ui/Select.vue";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";
import { cn, humaniseAgo } from "@/lib/utils";

import { dbReadScript, type Found, type Names } from "./api";
import { openDialog } from "./dialogs";
import { clearHistory } from "./history";
import { seconds } from "./jobs";
import { canSaveQueries, queriesOf, saveQuery } from "./queries";
import ResultsPane from "./ResultsPane.vue";
import SqlEditor from "./SqlEditor.vue";
import { explain, loadNames, run, runScript, stopQuery, type QueryTab, type Workspace } from "./workspace";

/** An editor over its results. It runs the selection, or the statement at the
 *  cursor, or everything. */
const props = defineProps<{ ws: Workspace; tab: QueryTab }>();

const editor = ref<InstanceType<typeof SqlEditor> | null>(null);
const engine = computed(() => props.ws.opened!.engine);

// The statement at the cursor

const statements = ref<Found[]>([]);
const cursor = ref(0);
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
async function split(): Promise<void> {
  const mine = ++asked;
  try {
    const found = await dbReadScript(engine.value, props.tab.text);
    if (mine === asked) statements.value = found;
  } catch {
    if (mine === asked) statements.value = [];
  }
}
watch(
  () => props.tab.text,
  () => {
    clearTimeout(timer);
    timer = setTimeout(() => void split(), 120);
  },
);
/** The one the cursor is in, or the last one before it. */
const active = computed(() => {
  const inside = statements.value.find((s) => cursor.value >= s.start && cursor.value <= s.end);
  return inside ?? [...statements.value].reverse().find((s) => s.end < cursor.value) ?? statements.value[0] ?? null;
});
const marked = computed(() => (statements.value.length > 1 && active.value ? { from: active.value.start, to: active.value.end } : null));

/** Where the failed statement went wrong, in the text of the editor. */
const problem = computed(() => {
  const { ran, offset, shown, text } = props.tab;
  const outcome = ran?.outcomes[shown];
  const position = outcome?.error?.server?.position;
  if (!outcome || !position || offset < 0) return null;
  const at = text.indexOf(outcome.sql, Math.max(0, offset - 1));
  return at < 0 ? null : at + position - 1;
});

const names = ref<Names[]>([]);
watch(
  () => [props.tab.database, props.ws.names[props.tab.database]],
  async () => (names.value = await loadNames(props.ws, props.tab.database)),
  { immediate: true },
);

// Running

async function start(all: boolean): Promise<void> {
  const selection = editor.value?.selection();
  if (!all && selection?.text.trim()) await runScript(props.ws, props.tab, selection.text, selection.from);
  else if (all) await runScript(props.ws, props.tab, props.tab.text, 0);
  else {
    await split();
    if (active.value) await runScript(props.ws, props.tab, props.tab.text.slice(active.value.start, active.value.end), active.value.start);
  }
}
async function startExplain(measure: boolean): Promise<void> {
  await split();
  const selection = editor.value?.selection().text.trim();
  const sql = selection || active.value?.sql;
  if (sql) await explain(props.ws, props.tab, sql, measure);
}
const finish = (statement: "COMMIT" | "ROLLBACK"): void => void run(props.ws, props.tab, [statement], -1, false);

const now = ref(Date.now());
const clock = setInterval(() => (now.value = Date.now()), 100);
const elapsed = computed(() => (props.tab.running ? seconds(Math.max(0, now.value - props.tab.running.since)) : ""));

onMounted(() => {
  void split();
  editor.value?.focus();
});
onBeforeUnmount(() => {
  clearInterval(clock);
  clearTimeout(timer);
});

// Saving and history

function save(): void {
  if (!canSaveQueries()) return;
  const known = queriesOf(props.ws.id).find((q) => q.id === props.tab.saved?.id);
  if (known) void saveQuery(props.ws, props.tab, known.name, known.connection_id === null);
  else openDialog.value = { type: "save_query", tab: props.tab };
}
const past = computed(() => props.ws.history.slice(0, 100));
const search = ref("");
const foundPast = computed(() => past.value.filter((p) => p.sql.toLowerCase().includes(search.value.trim().toLowerCase())));
const historyOpen = ref(false);
function take(sql: string): void {
  const text = /;\s*$/.test(sql) ? sql : `${sql};`;
  editor.value?.insert(props.tab.text.trim() ? `\n${text}\n` : text);
  historyOpen.value = false;
}

// The line between the editor and the results

const pane = ref<HTMLElement | null>(null);
function onSplit(event: PointerEvent): void {
  const box = pane.value!.getBoundingClientRect();
  const move = (e: PointerEvent): void => {
    props.tab.split = Math.min(0.85, Math.max(0.12, (e.clientY - box.top) / box.height));
  };
  const up = (): void => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  event.preventDefault();
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

const LIMITS = [100, 500, 1000, 5000, 20_000].map((n) => ({ value: String(n), label: `Up to ${n.toLocaleString("en-US")} rows` }));
const chord = (key: string, shift = false): string => formatChord({ mod: true, shift, key }, isMac());

defineExpose({ refresh: () => void start(false), find: () => editor.value?.focus() });
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="query-tab">
    <div class="flex h-11 shrink-0 items-center gap-1.5 border-b bg-card px-3">
      <Button v-if="tab.running" variant="outline" class="h-8 min-w-[124px] gap-1.5 px-3 text-[13px]" @click="stopQuery(ws, tab)">
        <Square class="!size-3 fill-current" /> Stop <span class="font-mono text-xs text-faint">{{ elapsed }}</span>
      </Button>
      <div v-else class="flex">
        <Button class="h-8 gap-1.5 px-3 text-[13px]" :title="`Run the selection, or the statement at the cursor (${chord('enter')})`" :disabled="!tab.text.trim()" @click="start(false)">
          <Play class="!size-3.5 fill-current" /> Run
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button class="h-8 border-l border-primary-foreground/25 px-1.5" aria-label="More ways to run" :disabled="!tab.text.trim()"><ChevronDown class="!size-3.5" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="min-w-[230px]">
            <DropdownMenuItem @select="start(false)">
              Run the statement <span class="ml-auto pl-6 text-xs text-faint">{{ chord("↵") }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem @select="start(true)">
              Run everything <span class="ml-auto pl-6 text-xs text-faint">{{ chord("↵", true) }}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem @select="startExplain(false)">Explain the statement</DropdownMenuItem>
            <DropdownMenuItem v-if="engine !== 'sqlite'" @select="startExplain(true)">Explain, and run it to measure</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Button
        variant="ghost"
        class="h-8 gap-1.5 px-2.5 text-[13px]"
        :disabled="!tab.text.trim() || !canSaveQueries() || (!!tab.saved && tab.saved.text === tab.text)"
        :title="canSaveQueries() ? chord('s') : 'Unlock the vault to save queries'"
        @click="save"
      >
        <Save /> {{ tab.saved && tab.saved.text === tab.text ? "Saved" : "Save" }}
      </Button>
      <DropdownMenu v-model:open="historyOpen">
        <DropdownMenuTrigger as-child>
          <Button variant="ghost" class="h-8 gap-1.5 px-2.5 text-[13px]"><History /> History</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-[460px] p-0">
          <template v-if="past.length">
            <div class="flex items-center gap-2 border-b p-2">
              <input
                v-model="search"
                class="h-7 min-w-0 flex-1 border border-input bg-card px-2 text-[13px] outline-none placeholder:text-faint"
                placeholder="Search the history"
                aria-label="Search the history"
                @keydown.stop
              />
              <Button variant="ghost" class="h-7 px-2 text-[12px]" @click="ws.history = clearHistory(ws.id)">Clear</Button>
            </div>
            <div class="max-h-[340px] overflow-y-auto">
              <DropdownMenuItem v-for="(p, i) in foundPast" :key="i" class="flex-col items-stretch gap-1 border-b px-3 py-2 last:border-b-0" @select="take(p.sql)">
                <span class="line-clamp-2 whitespace-pre-wrap break-words font-mono text-[12px] leading-snug">{{ p.sql }}</span>
                <span class="flex gap-3 text-[11px] text-faint">
                  <span>{{ humaniseAgo(p.at) }}</span>
                  <span v-if="p.rows === null" class="text-destructive">failed</span>
                  <span v-else>{{ p.rows.toLocaleString("en-US") }} {{ p.rows === 1 ? "row" : "rows" }}, {{ seconds(p.took_ms) }}</span>
                  <span v-if="p.database !== tab.database" class="font-mono">{{ p.database }}</span>
                </span>
              </DropdownMenuItem>
              <p v-if="!foundPast.length" class="px-3 py-6 text-center text-[13px] text-muted-foreground">No statement has this in it.</p>
            </div>
          </template>
          <p v-else class="px-4 py-6 text-center text-[13px] text-muted-foreground">
            What you run on this connection is kept here, on this computer. Statements that set a password are not.
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      <span class="ml-auto" />
      <span
        v-if="tab.transaction !== 'none'"
        class="flex h-8 shrink-0 items-center gap-1.5 border border-warning/50 bg-warning/10 pl-2.5 text-[12px]"
        role="status"
      >
        <span :class="cn('size-2', tab.transaction === 'failed' ? 'bg-destructive' : 'bg-warning')" aria-hidden="true" />
        {{ tab.transaction === "failed" ? "Transaction failed" : "Transaction open" }}
        <button v-if="tab.transaction === 'open'" type="button" class="h-full border-l border-warning/50 px-2.5 font-semibold hover:bg-warning/20" @click="finish('COMMIT')">
          Commit
        </button>
        <button type="button" class="h-full border-l border-warning/50 px-2.5 font-semibold hover:bg-warning/20" @click="finish('ROLLBACK')">Roll back</button>
      </span>
      <Select
        :model-value="String(tab.limit)"
        :options="LIMITS"
        aria-label="Rows to fetch"
        class="h-8 w-[150px] text-[12px] max-lg:hidden"
        @update:model-value="tab.limit = Number($event)"
      />
    </div>
    <div ref="pane" class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 shrink-0 bg-card" :style="{ height: `${tab.split * 100}%` }">
        <SqlEditor
          ref="editor"
          v-model="tab.text"
          :engine="engine"
          :names="names"
          :keep="tab.id"
          :active="marked"
          :problem="problem"
          label="SQL"
          placeholder="Write SQL. Names complete as you type."
          @move="cursor = $event"
          @run="start"
          @save="save"
        />
      </div>
      <div
        class="relative z-10 h-px shrink-0 bg-border after:absolute after:inset-x-0 after:-top-1 after:h-[9px] after:cursor-row-resize after:content-[''] hover:bg-brand"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Editor height"
        @pointerdown="onSplit"
        @dblclick="tab.split = 0.45"
      />
      <ResultsPane class="min-h-0 flex-1" :ws="ws" :tab="tab" @problem="problem !== null && editor?.goTo(problem)" />
    </div>
  </div>
</template>
