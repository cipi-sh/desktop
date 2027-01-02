<script setup lang="ts">
import { ChevronRight, Eraser, FileCode2, ScrollText, Search, Sparkles } from "lucide-vue-next";
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { SECTION_LABEL } from "@/components/ui/styles";
import { toastOnError } from "@/lib/toastActions";
import { humaniseBytes } from "@/lib/utils";

import { emptyLog, LEVELS, logsOf, readLog, type Entry, type Level, type Source } from "../api";
import { askAbout, clockOrDay, LEVEL_NAMES, LEVEL_TEXT, placeOf } from "../lib/words";
import StackList from "../parts/StackList.vue";
import { useObserve } from "../useObserve";
import { usePolled } from "../usePolled";

/** The logs as they are written, whoever writes them: the framework, PHP, and
 *  the programs Cipi runs for the site. */
const route = useRoute();
const router = useRouter();
const { site } = useObserve();

const polled = usePolled(() => logsOf(site.value), 2000, () => site.value);
/** An error may be in a log that PHP does not write any more, and that the
 *  list leaves out. */
const asked = String(route.query.log ?? "");
const logs = computed<Source[]>(() => {
  const all = polled.data.value;
  if (!all) return [];
  return !asked || all.some((l) => l.path === asked) ? all : [...all, { site: null, name: "PHP, some time ago", path: asked, bytes: 0, at: 0 }];
});
const groups = computed(() => {
  const out = new Map<string, Source[]>();
  for (const log of logs.value) {
    const name = log.site ?? "Written by PHP";
    out.set(name, [...(out.get(name) ?? []), log]);
  }
  return [...out].sort(([a], [b]) => Number(a === "Written by PHP") - Number(b === "Written by PHP") || a.localeCompare(b)).map(([name, list]) => ({ name, list }));
});
const path = ref(asked);
const log = computed(() => logs.value.find((l) => l.path === path.value) ?? [...logs.value].filter((l) => l.site).sort((a, b) => b.at - a.at)[0] ?? logs.value[0] ?? null);

// ── what is shown of it ──
const query = ref("");
const least = ref<Level>("debug");
const most = ref(300);
const open = ref(new Set<number>());
const LEAST = LEVELS.map((value) => ({ value, label: value === "debug" ? "Everything" : value === "critical" ? "Critical only" : `${LEVEL_NAMES[value]} and worse` }));
const entries = shallowRef<Entry[]>([]);
const visible = computed(() => {
  const q = query.value.trim().toLowerCase();
  const from = LEVELS.indexOf(least.value);
  return entries.value.filter((e) => LEVELS.indexOf(e.level) >= from && (!e.site || !site.value || e.site === site.value) && (!q || e.message.toLowerCase().includes(q) || e.context.toLowerCase().includes(q)));
});
function toggle(e: Entry): void {
  const next = new Set(open.value);
  if (!next.delete(e.offset)) next.add(e.offset);
  open.value = next;
}
const whose = (e: Entry): string | null => e.site ?? log.value?.site ?? null;
const inCode = (name: string, file: string, line: number): void => void router.push({ name: "site", params: { name, tab: "code" }, query: { path: file, line: String(line) } });
const ask = (name: string, e: Entry): void => void router.push({ name: "site", params: { name, tab: "code" }, query: { ask: askAbout({ thrown: e.thrown ?? { class: "", message: e.message, file: "", line: 0 }, site: name }, e) } });

// ── what it says ──
const from = ref(0);
const reading = ref(false);
const problem = ref("");
const follow = ref(true);
let turn = 0;
let goTo = route.query.at === undefined ? null : Number(route.query.at);

async function load(): Promise<void> {
  const now = log.value;
  const mine = ++turn;
  if (!now) return;
  reading.value = true;
  try {
    const page = await readLog(now, goTo === null ? null : goTo + 200_000);
    if (mine !== turn) return;
    entries.value = page.entries;
    from.value = page.from;
    problem.value = "";
  } catch (e) {
    if (mine === turn) problem.value = e instanceof Error ? e.message : String(e);
  }
  reading.value = false;
  if (goTo === null) return;
  const at = goTo;
  goTo = null;
  follow.value = false;
  open.value = new Set([at]);
  if (!visible.value.some((e) => e.offset === at)) least.value = "debug";
  most.value = Math.max(most.value, entries.value.findIndex((e) => e.offset === at) + 50);
  void nextTick(() => document.getElementById(`entry-${at}`)?.scrollIntoView({ block: "center" }));
}
async function older(): Promise<void> {
  const now = log.value;
  if (!now || !from.value) return;
  const mine = ++turn;
  reading.value = true;
  await toastOnError("Couldn't read further", async () => {
    const page = await readLog(now, from.value);
    if (mine !== turn) return;
    follow.value = false;
    entries.value = [...entries.value, ...page.entries];
    from.value = page.from;
    most.value += 300;
  });
  reading.value = false;
}
watch(
  () => log.value?.path,
  () => {
    entries.value = [];
    open.value = new Set();
    most.value = 300;
    void load();
  },
  { immediate: true },
);
// What is new comes by itself, as long as it is followed.
watch(
  () => log.value && `${log.value.bytes} ${log.value.at}`,
  (now, was) => void (was && now && follow.value && load()),
);
watch(follow, (on) => void (on && load()));

const emptying = ref(false);
const empty = (): void => void toastOnError("Couldn't empty the log", async () => {
  if (log.value) await emptyLog(log.value);
  await polled.refresh();
  await load();
});
</script>

<template>
  <div class="flex min-h-0 flex-1" data-testid="observe-logs">
    <EmptyState v-if="polled.data.value && !logs.length" page :icon="ScrollText" title="No log yet" :description="`${site ?? 'None of your sites'} ${site ? 'did not write' : 'wrote'} one. It shows up here when it does.`" />
    <div v-else-if="!polled.data.value" class="flex flex-1 items-center justify-center text-[13px] text-muted-foreground"><Spinner v-if="!polled.problem.value" />{{ polled.problem.value }}</div>
    <template v-else>
      <nav class="w-64 shrink-0 overflow-y-auto border-r py-2" aria-label="Logs">
        <section v-for="g in groups" :key="g.name" class="pb-2"><h3 class="truncate px-4 pb-1 pt-2" :class="SECTION_LABEL">{{ g.name }}</h3>
          <button v-for="l in g.list" :key="l.path" type="button" class="flex w-full items-baseline gap-2 px-4 py-1.5 text-left text-[13px]" :class="log?.path === l.path ? 'bg-selected font-medium' : 'hover:bg-accent/50'" :aria-current="log?.path === l.path" :title="l.path" @click="path = l.path"><span class="min-w-0 flex-1 truncate">{{ l.name.split("/").pop() }}</span><span class="shrink-0 text-[11.5px] font-normal text-faint">{{ humaniseBytes(l.bytes) }}</span></button>
        </section>
      </nav>
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex flex-wrap items-center gap-3 border-b px-4 py-2">
          <div class="relative min-w-40 max-w-sm flex-1"><Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" /><Input v-model="query" class="h-8 pl-8" placeholder="Find in what was read" aria-label="Find in the log" /></div>
          <Select v-model="least" :options="LEAST" aria-label="How bad, at least" />
          <label class="flex items-center gap-2 text-[13px]"><Switch v-model="follow" aria-label="Follow" />Follow</label>
          <Button variant="ghost" size="sm" class="ml-auto text-muted-foreground" :disabled="!log?.bytes" @click="emptying = true"><Eraser />Empty it</Button>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <p v-if="problem" class="px-5 py-4 text-[13px] text-destructive">{{ problem }}</p>
          <ol class="divide-y">
            <li v-for="e in visible.slice(0, most)" :id="`entry-${e.offset}`" :key="e.offset" style="content-visibility: auto; contain-intrinsic-size: auto 30px">
              <button type="button" class="flex w-full items-baseline gap-3 px-4 py-1.5 text-left hover:bg-accent/50" :aria-expanded="open.has(e.offset)" @click="toggle(e)">
                <ChevronRight class="size-3.5 shrink-0 translate-y-0.5 text-faint transition-transform" :class="open.has(e.offset) && 'rotate-90'" aria-hidden="true" />
                <time class="w-[4.6rem] shrink-0 whitespace-nowrap font-mono text-[11.5px] text-muted-foreground" :title="clockOrDay(e.at, 0)">{{ e.at ? new Date(e.at).toLocaleTimeString("en-GB") : "" }}</time>
                <span class="w-16 shrink-0 text-[12px] font-medium" :class="LEVEL_TEXT[e.level]">{{ LEVEL_NAMES[e.level] }}</span>
                <span class="min-w-0 flex-1 truncate font-mono text-[12.5px]">{{ e.message }}</span>
                <span v-if="e.site && !site" class="shrink-0 text-[12px] text-muted-foreground">{{ e.site }}</span>
              </button>
              <div v-if="open.has(e.offset)" class="flex flex-col gap-3 pb-4 pl-11 pr-5 pt-1">
                <p class="whitespace-pre-wrap break-words font-mono text-[12.5px]">{{ e.message }}</p>
                <p v-if="e.thrown?.class" class="text-[13px]"><span class="font-medium">{{ e.thrown.class }}</span><span class="text-muted-foreground"> at {{ placeOf(e.thrown) }}</span></p>
                <div v-if="whose(e) && e.level !== 'debug' && e.level !== 'info'" class="flex gap-2"><Button v-if="e.thrown?.file && !e.thrown.file.startsWith('/')" size="sm" @click="inCode(whose(e)!, e.thrown.file, e.thrown.line)"><FileCode2 />Open the code</Button><Button size="sm" variant="outline" @click="ask(whose(e)!, e)"><Sparkles />Ask the assistant</Button></div>
                <StackList v-if="e.stack.length" :stack="e.stack" @open="(f) => whose(e) && inCode(whose(e)!, f.file, f.line)" />
                <pre v-if="e.context && !e.stack.length" class="scrollbar-slim max-h-80 overflow-auto whitespace-pre-wrap break-words border bg-card px-3 py-2 font-mono text-[12px]">{{ e.context }}</pre>
              </div>
            </li>
          </ol>
          <div class="flex items-center gap-3 px-5 py-4 text-[13px] text-muted-foreground"><Spinner v-if="reading" class="size-4" /><Button v-if="visible.length > most" variant="outline" size="sm" @click="most += 500">Show more</Button><Button v-else-if="from > 0" variant="outline" size="sm" :disabled="reading" data-testid="older" @click="older">What came before</Button><span v-if="!reading && !visible.length">{{ entries.length ? "Nothing in what was read says that." : log?.bytes ? "" : "It is empty." }}</span></div>
        </div>
      </div>
    </template>
    <ConfirmDialog v-model:open="emptying" title="Empty this log?" confirm-label="Empty it" tone="danger" :icon="Eraser" @confirm="empty">What is written in {{ log?.name }} is deleted from this computer. The file stays, and what comes next is written in it.</ConfirmDialog>
  </div>
</template>
