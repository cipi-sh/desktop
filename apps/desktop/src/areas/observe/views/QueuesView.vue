<script setup lang="ts">
import { ChevronRight, Hammer, Layers, Play, RefreshCw, RotateCcw, Trash2, Wrench } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

import { useShells } from "@/areas/site/code/useShells";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { startService } from "@/ipc/client";
import type { ServiceStatus, SiteEntry } from "@/ipc/types";
import { formatCount } from "@/lib/insights";
import { toastOnError } from "@/lib/toastActions";

import { machine } from "../api";
import { forgetOf, HAS_QUEUE, retryOf, WORKER, workerOf, workersOf, type Failed, type Queue } from "../lib/queue";
import { APP_NAMES, clockOrDay, many, shortName } from "../lib/words";
import RunBox from "../parts/RunBox.vue";
import { useObserve } from "../useObserve";
import { usePolled } from "../usePolled";
import { useQueues } from "../useQueues";
import { useRun } from "../useRun";

/** What waits to be done in each site, who does it, and what was not done. */
const props = defineProps<{ sites: readonly SiteEntry[] }>();
const router = useRouter();
const { site, apps } = useObserve();
const { queues, reading, read } = useQueues();
const computer = usePolled(machine, 5000);

const asked = computed(() => props.sites.filter((s) => (!site.value || s.name === site.value) && HAS_QUEUE.includes(apps.value[s.name] ?? "other")));
const load = (): Promise<void> => read(asked.value, apps.value);
let clockwork: ReturnType<typeof setInterval>;
onMounted(() => {
  void load();
  // One site is asked often. All of them are many databases.
  clockwork = setInterval(() => document.visibilityState === "visible" && (site.value || asked.value.length < 6) && void load(), 5000);
});
onBeforeUnmount(() => clearInterval(clockwork));
watch(asked, load);

const busy = (q: Queue): boolean => q.lines.some((l) => l.waiting || l.running || l.later) || q.failures > 0;
const all = computed(() => asked.value.flatMap((s) => (queues.value[s.name] ? [queues.value[s.name]!] : [])));
/** What there is something to say of comes first. */
const shown = computed(() => (site.value ? all.value : [...all.value.filter(busy), ...all.value.filter((q) => !busy(q) && (q.problem || q.lines.length))]));
const quiet = computed(() => all.value.filter((q) => !shown.value.includes(q)));
const workers = (q: Queue): number => workersOf(q.site, computer.data.value?.taken ?? []).reduce((n, t) => n + t.processes, 0);
const waits = (q: Queue): number => q.lines.reduce((n, l) => n + l.waiting, 0);

const open = ref(new Set<string>());
function toggle(key: string): void {
  const next = new Set(open.value);
  if (!next.delete(key)) next.add(key);
  open.value = next;
}
const more = ref(new Set<string>());
const SOME = 8;
const failures = (q: Queue): Failed[] => (more.value.has(q.site) ? q.failed : q.failed.slice(0, SOME));

// ── what can be done ──
const { shown: running, start, stop, close } = useRun();
async function act(command: string[], q: Queue): Promise<void> {
  await start(q.site, command);
  await load();
}
const emptying = ref<Queue | null>(null);
const confirming = computed({ get: () => !!emptying.value, set: (on) => void (on || (emptying.value = null)) });
async function terminal(name: string, run: string, title: string): Promise<void> {
  await toastOnError("Couldn't start the terminal", async () => {
    await useShells(name).open({ run, title });
    await router.push({ name: "site", params: { name, tab: "code" }, query: { terminal: "1" } });
  });
}
const starting = ref("");
const wake = (s: ServiceStatus): void => void toastOnError(`Couldn't start ${s.display_name}`, async () => {
  starting.value = s.service;
  await startService(s.service).finally(() => (starting.value = ""));
  await load();
});
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="observe-queues">
    <EmptyState v-if="!asked.length" page :icon="Layers" title="No queue to look at" :description="site ? `Cipi reads the queues of Laravel, Symfony and WordPress, and ${site} is none of them.` : 'Cipi reads the queues of Laravel, Symfony and WordPress. None of your sites is one.'" />
    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex max-w-5xl flex-col gap-4 px-6 py-5">
        <p class="flex items-center gap-2 text-[13px] text-muted-foreground"><span class="flex-1">Read from where each site keeps them, without running its code.</span><Button variant="ghost" size="sm" :disabled="reading" @click="load"><Spinner v-if="reading" class="size-4" /><RefreshCw v-else />Read again</Button></p>
        <section v-for="q in shown" :key="q.site" :class="CARD" :data-testid="`queue-${q.site}`">
          <header class="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5">
            <h3 class="text-[15px] font-semibold">{{ q.site }}</h3><span class="text-[13px] text-muted-foreground">{{ APP_NAMES[q.app] }}<template v-if="q.store">, in its {{ q.store === "redis" ? "Redis" : "database" }}</template></span>
            <span class="ml-auto flex items-center gap-3 text-[13px]">
              <span v-if="workers(q)" class="flex items-center gap-2 text-success"><span class="size-2 rounded-full bg-live" />{{ many(workers(q), "worker") }}</span>
              <template v-else-if="WORKER[q.app] && !q.problem && !q.note"><span :class="waits(q) ? 'text-warning' : 'text-muted-foreground'">{{ waits(q) ? "Nobody works on it" : "No worker" }}</span><Button size="sm" :variant="waits(q) ? 'default' : 'outline'" data-testid="work" :title="workerOf(q)" @click="terminal(q.site, workerOf(q)!, 'Worker')"><Hammer />Start a worker</Button></template>
            </span>
          </header>
          <div v-if="q.note || q.problem" class="flex flex-wrap items-center gap-3 border-t px-5 py-4 text-[13.5px]" :class="q.problem ? '' : 'text-muted-foreground'"><span class="min-w-0 flex-1">{{ q.problem || q.note }}</span><Button v-if="q.fix" size="sm" :title="q.fix.command" @click="act(q.fix.command.split(' '), q)"><Wrench />{{ q.fix.label }}</Button><Button v-if="q.stopped" size="sm" :disabled="!!starting" @click="wake(q.stopped)"><Spinner v-if="starting" class="text-current" /><Play v-else />Start {{ q.stopped.display_name }}</Button></div>
          <template v-else>
            <table v-if="q.lines.length" class="w-full border-t text-[13px]">
              <thead class="text-left text-[12px] text-muted-foreground"><tr><th class="px-5 pb-1 pt-2.5 font-medium">Queue</th><th class="px-3 pb-1 pt-2.5 text-right font-medium">Waiting</th><th class="px-3 pb-1 pt-2.5 text-right font-medium">Being done</th><th class="px-3 pb-1 pt-2.5 text-right font-medium">For later</th><th class="px-5 pb-1 pt-2.5 text-right font-medium">The first waits since</th></tr></thead>
              <tbody><tr v-for="l in q.lines" :key="l.name"><td class="px-5 py-1.5 font-mono text-[12.5px]">{{ l.name }}</td><td class="px-3 py-1.5 text-right tabular-nums" :class="!l.waiting && 'text-faint'">{{ formatCount(l.waiting) }}</td><td class="px-3 py-1.5 text-right tabular-nums" :class="!l.running && 'text-faint'">{{ formatCount(l.running) }}</td><td class="px-3 py-1.5 text-right tabular-nums" :class="!l.later && 'text-faint'">{{ formatCount(l.later) }}</td><td class="px-5 py-1.5 text-right text-muted-foreground">{{ l.waiting ? clockOrDay(l.oldest) : "" }}</td></tr></tbody>
            </table>
            <p v-else class="border-t px-5 py-3.5 text-[13px] text-muted-foreground">Nothing is waiting.</p>

            <div v-if="q.batches.length" class="border-t px-5 py-3"><h4 class="mb-2" :class="SECTION_LABEL">Batches</h4><ul class="flex flex-col gap-2"><li v-for="b in q.batches.slice(0, 5)" :key="b.id" class="flex items-center gap-3 text-[13px]"><span class="w-48 shrink-0 truncate" :title="b.name">{{ b.name }}</span><span class="h-[5px] min-w-0 flex-1 bg-muted"><span class="block h-full bg-brand/60" :style="{ width: `${b.total ? ((b.total - b.pending) / b.total) * 100 : 0}%` }" /></span><span class="w-44 shrink-0 text-right tabular-nums text-muted-foreground">{{ formatCount(b.total - b.pending) }} of {{ formatCount(b.total) }}<span v-if="b.failed" class="text-destructive">, {{ b.failed }} failed</span><template v-if="b.state === 'cancelled'">, cancelled</template></span></li></ul></div>

            <div v-if="q.failures" class="border-t pb-2 pt-3">
              <header class="flex items-center gap-2 px-5 pb-1"><h4 class="flex-1" :class="SECTION_LABEL">{{ formatCount(q.failures) }} not done</h4><Button v-if="q.app !== 'wordpress'" variant="ghost" size="sm" data-testid="retry-all" @click="act(retryOf(q.app, null), q)"><RotateCcw />Try them all again</Button><Button v-if="q.app !== 'wordpress'" variant="ghost" size="sm" class="text-muted-foreground" data-testid="forget-all" @click="emptying = q"><Trash2 />Forget them all</Button></header>
              <ul><li v-for="f in failures(q)" :key="f.id">
                <div class="flex items-baseline gap-2 px-5 hover:bg-accent/50"><button type="button" class="flex min-w-0 flex-1 items-baseline gap-2 py-1.5 text-left" :aria-expanded="open.has(q.site + f.id)" @click="toggle(q.site + f.id)"><ChevronRight class="size-3.5 shrink-0 translate-y-0.5 text-faint transition-transform" :class="open.has(q.site + f.id) && 'rotate-90'" aria-hidden="true" /><span class="shrink-0 text-[13px] font-medium" :title="f.what">{{ shortName(f.what) }}</span><span class="min-w-0 flex-1 truncate text-[12.5px] text-destructive">{{ f.why }}</span><span class="shrink-0 text-[12px] text-muted-foreground">{{ clockOrDay(f.at) }}</span></button><Button variant="ghost" size="icon" class="size-7 shrink-0 self-center" aria-label="Try it again" title="Try it again" data-testid="retry" @click="act(retryOf(q.app, f.id), q)"><RotateCcw /></Button><Button variant="ghost" size="icon" class="size-7 shrink-0 self-center text-muted-foreground" aria-label="Forget it" title="Forget it" data-testid="forget" @click="act(forgetOf(q.app, f.id), q)"><Trash2 /></Button></div>
                <pre v-if="open.has(q.site + f.id)" class="scrollbar-slim mx-5 mb-3 ml-[2.6rem] max-h-72 overflow-auto whitespace-pre-wrap break-words border bg-background px-3 py-2 font-mono text-[12px]">{{ f.what }}{{ "\n" }}{{ f.text || f.why }}</pre>
              </li></ul>
              <button v-if="q.failed.length > SOME && !more.has(q.site)" type="button" class="px-5 py-1 text-[13px] font-medium text-brand hover:underline" @click="more = new Set([...more, q.site])">{{ q.failures > q.failed.length ? `The last ${q.failed.length}` : `All ${q.failed.length}` }}</button>
            </div>
          </template>
        </section>
        <p v-if="!site && quiet.length" class="text-[13px] leading-relaxed text-muted-foreground">Nothing waits in {{ quiet.map((q) => q.site).join(", ") }}.</p>
        <p v-if="reading && !all.length" class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" />Reading</p>
      </div>
    </div>
    <RunBox v-if="running.run" :run="running.run" @stop="stop" @close="close" />
    <ConfirmDialog v-model:open="confirming" title="Forget what was not done?" confirm-label="Forget them all" tone="danger" :icon="Trash2" @confirm="emptying && act(forgetOf(emptying.app, null), emptying)">{{ emptying ? many(emptying.failures, "job") : "" }} of {{ emptying?.site }} will not be tried again, and what they say is deleted.</ConfirmDialog>
  </div>
</template>
