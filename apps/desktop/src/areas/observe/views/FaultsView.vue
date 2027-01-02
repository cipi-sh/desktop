<script setup lang="ts">
import { BugOff, Copy, EyeOff, FileCode2, RotateCcw, ScrollText, Search, Sparkles } from "lucide-vue-next";
import { computed, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { SECTION_LABEL } from "@/components/ui/styles";
import { copyWithToast } from "@/lib/toastActions";

import { entryOf, faultsOf, type Entry, type Fault } from "../api";
import { askAbout, clockOrDay, hiddenFaults, hideFault, isHidden, LEVEL_TEXT, many, moment, placeOf, times, titleOf } from "../lib/words";
import StackList from "../parts/StackList.vue";
import { MILLIS, RANGE_WORDS, useObserve } from "../useObserve";
import { usePolled } from "../usePolled";

/** What went wrong, each error once: where, how many times, and how the site
 *  got there. Read from the logs the sites write anyway. */
const route = useRoute();
const router = useRouter();
const { site, range } = useObserve();

const polled = usePolled(() => faultsOf(site.value, Date.now() - MILLIS[range.value]), 5000, () => [site.value, range.value]);
const query = ref("");
const hidden = ref(hiddenFaults());
const putAway = ref(false);
const all = computed(() => polled.data.value ?? []);
const away = computed(() => all.value.filter((f) => isHidden(f, hidden.value)).length);
const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return all.value.filter((f) => isHidden(f, hidden.value) === putAway.value && (!q || `${f.thrown.class} ${f.thrown.message} ${f.thrown.file} ${f.site}`.toLowerCase().includes(q)));
});

const picked = ref(String(route.query.key ?? ""));
const fault = computed(() => shown.value.find((f) => f.key === picked.value) ?? shown.value[0] ?? null);

// ── the one that is looked at ──
const entry = shallowRef<Entry | null>(null);
const reading = ref(false);
watch(
  () => fault.value && `${fault.value.key} ${fault.value.source} ${fault.value.offset}`,
  async (now) => {
    entry.value = null;
    const f = fault.value;
    if (!now || !f) return;
    reading.value = true;
    const found = await entryOf(f).catch(() => null);
    if (fault.value?.key !== f.key) return;
    entry.value = found;
    reading.value = false;
  },
  { immediate: true },
);
/** What came with it, without the trace, which is drawn. */
const context = computed(() => {
  const text = entry.value?.context ?? "";
  const cut = text.search(/,?\s*"exception":"\[object\]|\n\[stacktrace\]|^#0 |\nStack trace:|^Stack trace:/m);
  const rest = (cut >= 0 ? text.slice(0, cut) : text).trim();
  return rest.replace(/^\{\s*$/, "").slice(0, 6000);
});

const inCode = (path: string, line: number): void => void router.push({ name: "site", params: { name: fault.value!.site, tab: "code" }, query: { path, ...(line ? { line: String(line) } : {}) } });
const ask = (): void => void router.push({ name: "site", params: { name: fault.value!.site, tab: "code" }, query: { ask: askAbout(fault.value!, entry.value) } });
const copy = (): void => void copyWithToast(askAbout(fault.value!, entry.value), { title: "Copied", detail: "Paste it in any assistant." });
const inLog = (f: Fault): void => void router.push({ path: "/observe/logs", query: { log: f.source, at: String(f.offset) } });
const inSite = (file: string): boolean => !!file && !file.startsWith("/") && /\.\w+$/.test(file);
function putOff(f: Fault): void {
  hidden.value = hideFault(f, !putAway.value);
  if (!away.value) putAway.value = false;
}
</script>

<template>
  <div class="flex min-h-0 flex-1" data-testid="observe-exceptions">
    <EmptyState v-if="polled.data.value && !all.length" page :icon="BugOff" title="Nothing went wrong" :description="`The logs of ${site ?? 'your sites'} tell of no error in ${RANGE_WORDS[range]}.`"><Button v-if="range !== '24h'" variant="outline" @click="range = '24h'">Look at the last 24 hours</Button></EmptyState>
    <div v-else-if="!polled.data.value" class="flex flex-1 items-center justify-center gap-2 text-[13px] text-muted-foreground"><InfoBanner v-if="polled.problem.value" variant="destructive">{{ polled.problem.value }}</InfoBanner><Spinner v-else /></div>
    <template v-else>
      <div class="flex w-[380px] shrink-0 flex-col border-r">
        <div class="flex items-center gap-2 border-b px-3 py-2"><div class="relative min-w-0 flex-1"><Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" /><Input v-model="query" class="h-8 pl-8" placeholder="Find an error" aria-label="Find an error" /></div><Button v-if="away || putAway" variant="ghost" size="sm" class="shrink-0" @click="putAway = !putAway">{{ putAway ? "Back" : `${away} put away` }}</Button></div>
        <ul class="min-h-0 flex-1 divide-y overflow-y-auto">
          <li v-for="f in shown" :key="f.key"><button type="button" class="flex w-full flex-col gap-0.5 px-4 py-2.5 text-left" :class="fault?.key === f.key ? 'bg-selected' : 'hover:bg-accent/50'" :aria-current="fault?.key === f.key" :data-testid="`fault-${f.key}`" @click="picked = f.key">
            <span class="flex w-full items-baseline gap-2"><span class="min-w-0 truncate text-[13.5px] font-semibold" :class="LEVEL_TEXT[f.level]">{{ titleOf(f.thrown) }}</span><span class="ml-auto shrink-0 text-[12px] tabular-nums text-muted-foreground">{{ times(f.count) }}</span></span>
            <span v-if="f.thrown.class" class="line-clamp-2 break-words text-[12.5px]">{{ f.thrown.message }}</span>
            <span class="flex w-full items-baseline gap-2 text-[12px] text-muted-foreground"><span v-if="!site" class="shrink-0">{{ f.site }}</span><span class="min-w-0 truncate font-mono text-[11.5px]">{{ placeOf(f.thrown) }}</span><span class="ml-auto shrink-0">{{ clockOrDay(f.last) }}</span></span>
          </button></li>
          <li v-if="!shown.length" class="px-4 py-6 text-center text-[13px] text-muted-foreground">{{ query ? "No error says that." : "Nothing new. What you put away comes back if it happens again." }}</li>
        </ul>
      </div>
      <div class="min-w-0 flex-1 overflow-y-auto">
        <div v-if="fault" class="flex max-w-4xl flex-col gap-5 px-6 py-5">
          <header>
            <p class="break-all font-mono text-[12.5px] text-muted-foreground">{{ fault.thrown.class || `An error ${fault.site} wrote down` }}</p>
            <h2 class="mt-1 whitespace-pre-wrap break-words text-[17px] font-semibold leading-snug" data-testid="fault-message">{{ fault.thrown.message }}</h2>
            <p class="mt-2 text-[13px] text-muted-foreground">In {{ fault.site }}<template v-if="fault.thrown.file">, at <button v-if="inSite(fault.thrown.file)" type="button" class="break-all font-mono text-[12.5px] text-foreground hover:underline" @click="inCode(fault.thrown.file, fault.thrown.line)">{{ placeOf(fault.thrown) }}</button><span v-else class="break-all font-mono text-[12.5px]">{{ placeOf(fault.thrown) }}</span></template></p>
            <div class="mt-4 flex flex-wrap gap-2">
              <Button v-if="inSite(fault.thrown.file)" size="sm" data-testid="open-code" @click="inCode(fault.thrown.file, fault.thrown.line)"><FileCode2 />Open the code</Button>
              <Button size="sm" variant="outline" data-testid="ask" @click="ask"><Sparkles />Ask the assistant</Button>
              <Button size="sm" variant="outline" @click="copy"><Copy />Copy for an assistant</Button>
              <Button size="sm" variant="outline" data-testid="in-log" @click="inLog(fault)"><ScrollText />See it in the log</Button>
              <Button size="sm" variant="ghost" data-testid="put-away" title="It comes back if it happens again" @click="putOff(fault)"><RotateCcw v-if="putAway" /><EyeOff v-else />{{ putAway ? "Take it back" : "Put it away" }}</Button>
            </div>
          </header>
          <dl class="flex flex-wrap gap-x-10 gap-y-2 text-[13px]"><div><dt class="text-[12px] text-muted-foreground">It happened</dt><dd>{{ times(fault.count) }}</dd></div><div v-if="fault.last"><dt class="text-[12px] text-muted-foreground">The last time</dt><dd>{{ moment(fault.last) }}</dd></div><div v-if="fault.first && fault.count > 1"><dt class="text-[12px] text-muted-foreground">The first</dt><dd>{{ moment(fault.first) }}</dd></div><div><dt class="text-[12px] text-muted-foreground">Written in</dt><dd class="font-mono text-[12.5px]">{{ fault.source_name }}</dd></div></dl>
          <section v-if="entry?.stack.length"><h3 class="mb-2" :class="SECTION_LABEL">How it got there</h3><StackList :key="fault.key" :stack="entry.stack" @open="(f) => inCode(f.file, f.line)" /></section>
          <section v-if="context"><h3 class="mb-2" :class="SECTION_LABEL">What came with it</h3><pre class="scrollbar-slim max-h-80 overflow-auto whitespace-pre-wrap break-words border bg-card px-3 py-2 font-mono text-[12px]">{{ context }}</pre></section>
          <p v-if="!reading && entry && !entry.stack.length" class="text-[13px] text-muted-foreground">The log does not say which steps led here.</p>
          <p v-if="!reading && !entry" class="text-[13px] text-muted-foreground">The log does not have the details any more.</p>
          <p v-if="fault.times.length > 1" class="text-[12.5px] text-muted-foreground">{{ many(fault.times.length, "time") }}: {{ fault.times.slice(0, 12).map((t) => clockOrDay(t)).join(", ") }}{{ fault.times.length > 12 ? "…" : "" }}</p>
        </div>
      </div>
    </template>
  </div>
</template>
