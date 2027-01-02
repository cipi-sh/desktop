<script setup lang="ts">
import { CalendarClock, Hammer, Play, RefreshCw } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";

import { useShells } from "@/areas/site/code/useShells";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD } from "@/components/ui/styles";
import type { SiteEntry } from "@/ipc/types";
import { toastOnError } from "@/lib/toastActions";

import { machine } from "../api";
import { HAS_SCHEDULE, RUNNER, runnerOf, scheduleOf, type Turn } from "../lib/schedule";
import { APP_NAMES, moment, until } from "../lib/words";
import RunBox from "../parts/RunBox.vue";
import { useObserve } from "../useObserve";
import { usePolled } from "../usePolled";
import { useRun } from "../useRun";

/** What the sites do by themselves, when, and whether somebody starts them. */
const props = defineProps<{ sites: readonly SiteEntry[] }>();
const router = useRouter();
const { site, apps } = useObserve();
const computer = usePolled(machine, 5000);

interface Found {
  turns: Turn[];
  note: string;
  problem: string;
}
const found = reactive<Record<string, Found>>({});
const reading = ref(false);
const asked = computed(() => props.sites.filter((s) => (!site.value || s.name === site.value) && HAS_SCHEDULE.includes(apps.value[s.name] ?? "other")));

/** The framework of each starts for it, so they go a few at a time. */
async function load(again = false): Promise<void> {
  if (reading.value) return;
  reading.value = true;
  const left = asked.value.filter((s) => again || !found[s.name]);
  const work = async (): Promise<void> => {
    for (let s = left.shift(); s; s = left.shift()) {
      const name = s.name;
      try {
        found[name] = { ...(await scheduleOf(name, apps.value[name]!)), problem: "" };
      } catch (e) {
        found[name] = { turns: [], note: "", problem: e instanceof Error ? e.message : String((e as { message?: string }).message ?? e) };
      }
    }
  };
  await Promise.all([work(), work(), work()]);
  reading.value = false;
  if (asked.value.some((s) => !found[s.name])) void load();
}
onMounted(() => void load());
watch(asked, () => void load());

const now = ref(Date.now());
const clockwork = setInterval(() => (now.value = Date.now()), 15_000);
onBeforeUnmount(() => clearInterval(clockwork));
/** The next time is asked again once it passed. */
watch(now, (at) => {
  for (const s of asked.value) {
    const f = found[s.name];
    if (f?.turns.some((t) => t.next !== null && t.next < at - 60_000) && apps.value[s.name] !== "wordpress") delete found[s.name];
  }
  if (asked.value.some((s) => !found[s.name])) void load();
});

const shown = computed(() => asked.value.flatMap((s) => (found[s.name] && (site.value || found[s.name]!.turns.length || found[s.name]!.problem) ? [{ name: s.name, app: apps.value[s.name]!, ...found[s.name]! }] : [])));
const without = computed(() => asked.value.filter((s) => found[s.name] && !shown.value.some((x) => x.name === s.name)));

const { shown: running, start, stop, close } = useRun();
const run = (name: string, command: string[]): void => void start(name, command);
async function keep(name: string, command: string): Promise<void> {
  await toastOnError("Couldn't start the terminal", async () => {
    await useShells(name).open({ run: command, title: "Scheduler" });
    await router.push({ name: "site", params: { name, tab: "code" }, query: { terminal: "1" } });
  });
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="observe-schedule">
    <EmptyState v-if="!asked.length" page :icon="CalendarClock" title="No schedule to look at" :description="site ? `Cipi reads the schedule of Laravel, Symfony and WordPress, and ${site} is none of them.` : 'Cipi reads the schedule of Laravel, Symfony and WordPress. None of your sites is one.'" />
    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex max-w-5xl flex-col gap-4 px-6 py-5">
        <p class="flex items-center gap-2 text-[13px] text-muted-foreground"><span class="flex-1">What each site says it does by itself.</span><Button variant="ghost" size="sm" :disabled="reading" @click="load(true)"><Spinner v-if="reading" class="size-4" /><RefreshCw v-else />Ask again</Button></p>
        <section v-for="s in shown" :key="s.name" :class="CARD" :data-testid="`schedule-${s.name}`">
          <header class="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5"><h3 class="text-[15px] font-semibold">{{ s.name }}</h3><span class="text-[13px] text-muted-foreground">{{ APP_NAMES[s.app] }}</span>
            <span v-if="s.turns.length" class="ml-auto flex items-center gap-3 text-[13px]"><span v-if="s.app === 'wordpress'" class="text-muted-foreground">WordPress does them when somebody visits the site</span><span v-else-if="runnerOf(s.name, computer.data.value?.taken ?? [])" class="flex items-center gap-2 text-success"><span class="size-2 rounded-full bg-live" />They start by themselves</span><template v-else><span class="text-warning">Nobody starts them here</span><Button size="sm" :title="RUNNER[s.app]" data-testid="keep" @click="keep(s.name, RUNNER[s.app]!)"><Hammer />Start them at their time</Button></template></span>
          </header>
          <pre v-if="s.problem" class="scrollbar-slim overflow-x-auto whitespace-pre-wrap border-t px-5 py-3 font-mono text-[12px] text-destructive">{{ s.problem }}</pre>
          <p v-else-if="!s.turns.length" class="border-t px-5 py-4 text-[13.5px] text-muted-foreground">{{ s.note || "It does nothing by itself." }}</p>
          <ul v-else class="divide-y border-t"><li v-for="t in s.turns" :key="t.what + t.written" class="flex items-center gap-4 px-5 py-2.5"><span class="min-w-0 flex-1"><span class="block truncate font-mono text-[12.5px]" :title="t.what">{{ t.what }}</span><span v-if="t.about" class="block truncate text-[12.5px] text-muted-foreground">{{ t.about }}</span></span><span class="w-56 shrink-0 text-[13px]" :title="t.written">{{ t.when }}</span><span class="w-24 shrink-0 text-right text-[13px] tabular-nums" :class="until(t.next, now) === 'late' ? 'text-warning' : 'text-muted-foreground'" :title="moment(t.next)">{{ until(t.next, now) }}</span><Button v-if="t.run" variant="ghost" size="icon" class="size-8 shrink-0" :aria-label="`Do ${t.what} now`" title="Do it now" @click="run(s.name, t.run)"><Play /></Button><span v-else class="size-8 shrink-0" /></li></ul>
        </section>
        <p v-if="!site && without.length" class="text-[13px] leading-relaxed text-muted-foreground">Nothing is scheduled in {{ without.map((s) => s.name).join(", ") }}.</p>
        <p v-if="reading && !shown.length" class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" />Asking the sites</p>
      </div>
    </div>
    <RunBox v-if="running.run" :run="running.run" @stop="stop" @close="close" />
  </div>
</template>
