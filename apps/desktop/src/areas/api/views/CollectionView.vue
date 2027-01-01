<script setup lang="ts">
import { BadgeCheck, ChevronRight, CircleAlert, CircleDashed, Play, RefreshCw, Share, Square } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import { millis } from "@/areas/toolbox/lib/words";
import Markdown from "@/components/markdown/Markdown.vue";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { countRequests, requestsOf, titleOf, type Item, type Request } from "../lib/model";
import type { Refreshed } from "../lib/spec/read";
import { scopeOf } from "../lib/variables";
import { dialogs, query, unfold, wanted } from "../state";
import { useApi } from "../store";
import AuthForm from "../ui/AuthForm.vue";
import Dialogs from "../ui/Dialogs.vue";
import EnvironmentPicker from "../ui/EnvironmentPicker.vue";
import Method from "../ui/Method.vue";
import Reference from "../ui/Reference.vue";
import VariableRows from "../ui/VariableRows.vue";

/** A collection: what the API does, how to reach it, and all of it at once. */
const api = useApi();
const route = useRoute();
const router = useRouter();
const { sites } = useSites();

const id = computed(() => String(route.params.id ?? ""));
const collection = computed(() => api.workspace.collections.find((c) => c.id === id.value) ?? null);
const scope = computed(() => scopeOf(collection.value, api.environment.value));
const spec = computed(() => api.specs.get(id.value) ?? null);

const TABS = [{ id: "read", label: "Requests" }, { id: "settings", label: "Address and sign-in" }, { id: "run", label: "Run" }];
const tab = computed(() => TABS.find((t) => t.id === route.query.tab)?.id ?? "read");
const go = (to: string): void => void router.replace({ path: route.path, query: to === "read" ? {} : { tab: to } });

// ── what it does ──
const groups = computed(() => {
  const out: { id: string; name: string; note: string; requests: Request[] }[] = [];
  const see = (items: Item[], group: { id: string; name: string; note: string }): void => {
    const own = items.filter((i): i is Request => i.kind === "request");
    if (own.length) out.push({ ...group, requests: own });
    items.forEach((i) => i.kind === "folder" && see(i.items, { id: i.id, name: group.name ? `${group.name} / ${i.name}` : i.name, note: i.note }));
  };
  if (collection.value) see(collection.value.items, { id: "", name: "", note: "" });
  return out;
});
const shown = ref<string | null>(null);
const words = ref("");
const visible = computed(() => {
  const w = words.value.trim().toLowerCase();
  return !w ? groups.value : groups.value.map((g) => ({ ...g, requests: g.requests.filter((r) => `${g.name} ${r.method} ${titleOf(r)} ${r.url}`.toLowerCase().includes(w)) })).filter((g) => g.requests.length);
});
/** The address without the variable that they all begin with. */
const plain = (url: string): string => url.replace(/^\{\{base_url\}\}/, "") || "/";

// ── its source ──
const reading = ref(false);
const problem = ref("");
const news = ref<Refreshed | null>(null);
watch(
  () => [id.value, collection.value !== null] as const,
  ([, there]) => {
    news.value = null;
    problem.value = "";
    shown.value = null;
    if (!there) return;
    unfold(id.value, true);
    if (collection.value?.source?.type === "openapi" && !spec.value) void api.readAgain(collection.value).catch(() => undefined);
  },
  { immediate: true },
);
async function update(): Promise<void> {
  if (!collection.value) return;
  reading.value = true;
  problem.value = "";
  try {
    news.value = await api.refreshCollection(collection.value);
  } catch (e) {
    problem.value = (e as { message: string }).message;
  }
  reading.value = false;
}
const newer = computed(() => !!spec.value && !!collection.value?.source?.version && spec.value.version !== collection.value.source.version);
const removeGone = (): void => {
  news.value?.gone.forEach((g) => api.remove(g.id));
  if (news.value) news.value = { ...news.value, gone: [] };
};

// ── all of it ──
type State = "waiting" | "running" | "ok" | "bad" | "skipped";
const chosen = ref<Set<string>>(new Set());
const states = ref(new Map<string, State>());
const running = ref(false);
const halt = ref(false);
const ALL = computed(() => (collection.value ? [...requestsOf(collection.value.items)] : []));
/** What only reads is run by itself; what writes has to be chosen. */
watch(() => [id.value, ALL.value.length], () => (chosen.value = new Set(ALL.value.filter((r) => ["GET", "HEAD"].includes(r.method)).map((r) => r.id))), { immediate: true });
const pick = (r: Request): void => {
  const next = new Set(chosen.value);
  if (!next.delete(r.id)) next.add(r.id);
  chosen.value = next;
};
const pickAll = (): void => void (chosen.value = chosen.value.size === ALL.value.length ? new Set() : new Set(ALL.value.map((r) => r.id)));
const stopAtFirst = ref(false);
let now: string | null = null;
async function run(): Promise<void> {
  running.value = true;
  halt.value = false;
  const list = ALL.value.filter((r) => chosen.value.has(r.id));
  states.value = new Map(list.map((r) => [r.id, "waiting"]));
  for (const r of list) {
    if (halt.value) {
      states.value.set(r.id, "skipped");
      continue;
    }
    states.value.set(r.id, "running");
    now = r.id;
    const done = await api.send(r.id);
    const ok = !!done?.exchange && done.results.every((c) => c.ok) && !done.lost.length && (done.results.length > 0 || done.exchange.status < 400);
    states.value.set(r.id, !done && halt.value ? "skipped" : ok ? "ok" : "bad");
    if (!ok && stopAtFirst.value) halt.value = true;
  }
  now = null;
  running.value = false;
}
function stop(): void {
  halt.value = true;
  if (now) api.stop(now);
}
const tally = computed(() => {
  const all = [...states.value.values()];
  return { ok: all.filter((s) => s === "ok").length, bad: all.filter((s) => s === "bad").length, all: all.length, time: [...states.value.keys()].reduce((n, k) => n + (api.answers.get(k)?.exchange?.timing.total ?? 0), 0) };
});
function why(r: Request): string {
  const done = api.answers.get(r.id);
  const lacks = api.missing.get(r.id);
  if (lacks?.length) return `It lacks ${lacks.join(", ")}`;
  if (!done) return "";
  if (done.error) return done.error.message;
  const bad = done.results.find((c) => !c.ok);
  return bad ? `${bad.text}: it was ${bad.found || "nothing"}` : done.lost.length ? `It did not have ${done.lost.join(", ")}` : done.departs[0] ?? "";
}

let clear: () => void = () => {};
onMounted(() => {
  clear = registerViewActions({ find: () => ((query.value = ""), wanted.value++), create: () => collection.value && void router.push(`/api/r/${api.addRequest(collection.value.items, { url: "{{base_url}}/" }).id}`) });
});
onBeforeUnmount(() => {
  clear();
  stop();
});
const WHERE = { openapi: "its OpenAPI file", wordpress: "the API of WordPress", routes: "the routes of Laravel" } as const;
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="collection?.name ?? 'API'">
      <template #actions>
        <EnvironmentPicker />
        <Button v-if="collection" variant="outline" size="sm" data-testid="export" @click="dialogs.export = collection"><Share />Export</Button>
      </template>
    </PageHeader>
    <template v-if="collection">
      <nav role="tablist" aria-label="Parts of the collection" class="flex h-10 shrink-0 items-stretch gap-1 border-b px-4">
        <button v-for="t in TABS" :key="t.id" type="button" role="tab" :aria-selected="tab === t.id" :data-testid="`collection-${t.id}`" class="border-b-2 border-transparent px-3 text-[13.5px] font-medium text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground" @click="go(t.id)">{{ t.label }}</button>
      </nav>
      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div class="mx-auto flex max-w-4xl flex-col gap-6">
          <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
          <InfoBanner v-if="newer && !news" variant="info">Version {{ spec?.version }} of the API is out; this collection is made from {{ collection.source?.version }}. <button type="button" class="font-semibold underline" @click="update">Update it</button></InfoBanner>
          <InfoBanner v-if="news" variant="info"><template v-if="!news.added.length && !news.changed.length && !news.gone.length">Nothing has changed since the last time.</template><template v-else>{{ news.added.length }} new, {{ news.changed.length }} changed. What you wrote is as it was.<template v-if="news.gone.length"> {{ news.gone.length }} no longer in the file: {{ news.gone.slice(0, 4).map((g) => g.name).join(", ") }}{{ news.gone.length > 4 ? "…" : "" }}. <button type="button" class="font-semibold underline" @click="removeGone">Remove them</button></template></template></InfoBanner>

          <template v-if="tab === 'read'">
            <div class="flex items-center gap-3">
              <Input v-model="words" class="h-8 max-w-72 text-[13px]" placeholder="Filter" aria-label="Filter the requests" />
              <p class="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{{ countRequests(collection.items) }} requests<template v-if="collection.source">, from {{ WHERE[collection.source.type] }}</template></p>
              <Button v-if="collection.source?.type === 'openapi'" variant="ghost" size="sm" class="text-muted-foreground" :disabled="reading" :title="collection.source.from" data-testid="refresh" @click="update"><RefreshCw :class="reading && 'animate-spin'" />Read the file again</Button>
            </div>
            <Markdown v-if="collection.note && !words" :text="collection.note" />
            <section v-for="g in visible" :key="g.id">
              <h2 v-if="g.name" class="mb-1 text-[15px] font-semibold">{{ g.name }}</h2>
              <p v-if="g.note" class="mb-2 text-[13px] text-muted-foreground">{{ g.note }}</p>
              <ul class="divide-y" :class="CARD">
                <li v-for="r in g.requests" :key="r.id">
                  <div class="group flex items-center hover:bg-accent/60">
                    <button type="button" class="grid h-9 w-9 shrink-0 place-items-center text-faint hover:text-foreground" :aria-expanded="shown === r.id" :aria-label="`What ${titleOf(r)} takes and gives`" @click="shown = shown === r.id ? null : r.id"><ChevronRight class="size-4 transition-transform" :class="shown === r.id && 'rotate-90'" /></button>
                    <button type="button" class="flex h-9 min-w-0 flex-1 items-center gap-2 pr-4 text-left text-[13.5px]" data-testid="open-request" @click="router.push(`/api/r/${r.id}`)"><Method :method="r.method" /><span class="min-w-0 max-w-[55%] shrink-0 truncate font-medium">{{ titleOf(r) }}</span><span class="min-w-0 flex-1 truncate text-right font-mono text-[12px] text-muted-foreground">{{ plain(r.url) }}</span></button>
                  </div>
                  <div v-if="shown === r.id" class="border-t bg-background px-5 py-4">
                    <Reference v-if="spec && api.operationOf(r)" :spec="spec" :operation="api.operationOf(r)!.operation" />
                    <Markdown v-else-if="r.note" :text="r.note" />
                    <p v-else class="text-[13px] text-muted-foreground">Nothing more is known about it. Open it to write a note.</p>
                  </div>
                </li>
              </ul>
            </section>
            <p v-if="!visible.length" class="text-[13.5px] text-muted-foreground">{{ words ? "No request has these words." : "Nothing in it yet. Add a request from its menu in the sidebar, or import an OpenAPI file." }}</p>
          </template>

          <template v-else-if="tab === 'settings'">
            <section class="grid max-w-2xl grid-cols-[150px_1fr] items-center gap-x-3 gap-y-3 text-[13px]">
              <span class="text-muted-foreground">Name</span><Input v-model="collection.name" class="h-8" aria-label="Name" />
              <span class="text-muted-foreground">Site</span><Select :model-value="collection.site ?? ''" :options="[{ value: '', label: 'None of this computer' }, ...sites.map((s) => ({ value: s.name, label: s.name }))]" class="w-60 text-[13px]" aria-label="Site" @update:model-value="(s) => (collection!.site = s || null)" />
              <template v-if="collection.source"><span class="text-muted-foreground">Made from</span><span class="truncate font-mono text-[12.5px]" :title="collection.source.from">{{ collection.source.from }}</span></template>
            </section>
            <section><h2 class="mb-2 text-[15px] font-semibold">Sign-in</h2><AuthForm v-model="collection.auth" :scope="scope" /></section>
            <section><h2 class="text-[15px] font-semibold">Variables</h2><p class="mb-2 text-[13px] text-muted-foreground"><span class="font-mono text-[12.5px]">base_url</span> is the address that the requests begin with. An environment can give the same names other values.</p><VariableRows v-model="collection.variables" /></section>
            <section><h2 class="mb-2 text-[15px] font-semibold">Notes</h2><textarea v-model="collection.note" class="h-32 w-full resize-y border bg-card p-3 text-[13.5px] leading-relaxed placeholder:text-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" placeholder="What this API is for. Markdown, if you like." aria-label="Notes" /></section>
          </template>

          <template v-else>
            <div class="flex items-center gap-4">
              <p class="min-w-0 flex-1 text-[13.5px] text-muted-foreground" data-testid="tally"><template v-if="tally.all"><span class="font-semibold text-foreground">{{ tally.ok }} of {{ tally.all }} as expected</span><template v-if="tally.bad">, <span class="font-semibold text-destructive">{{ tally.bad }} not</span></template>, in {{ millis(tally.time) }}</template><template v-else>One after the other, in this order: what one keeps, the next can use. Only what reads is chosen at first.</template></p>
              <label class="flex items-center gap-2 text-[13px]"><input v-model="stopAtFirst" type="checkbox" class="size-[15px] accent-[hsl(var(--brand))]" />Stop at the first problem</label>
              <Button v-if="running" variant="outline" size="sm" @click="stop"><Square />Stop</Button>
              <Button v-else size="sm" :disabled="!chosen.size" data-testid="run" @click="run"><Play />Run {{ chosen.size }}</Button>
            </div>
            <div :class="CARD">
              <label class="flex h-9 items-center gap-3 border-b px-3" :class="SECTION_LABEL"><input type="checkbox" class="size-[15px] accent-[hsl(var(--brand))]" :checked="chosen.size === ALL.length" :indeterminate="chosen.size > 0 && chosen.size < ALL.length" @change="pickAll" />All of them</label>
              <div v-for="r in ALL" :key="r.id" class="flex h-9 items-center gap-3 border-b px-3 text-[13px] last:border-b-0" data-testid="run-row">
                <input type="checkbox" class="size-[15px] shrink-0 accent-[hsl(var(--brand))]" :checked="chosen.has(r.id)" :disabled="running" :aria-label="`Run ${titleOf(r)}`" @change="pick(r)" />
                <Spinner v-if="states.get(r.id) === 'running'" class="size-4 shrink-0" /><component :is="states.get(r.id) === 'ok' ? BadgeCheck : states.get(r.id) === 'bad' ? CircleAlert : CircleDashed" v-else class="size-4 shrink-0" :class="states.get(r.id) === 'ok' ? 'text-success' : states.get(r.id) === 'bad' ? 'text-destructive' : 'text-faint/60'" />
                <button type="button" class="flex min-w-0 shrink-0 items-center gap-1 hover:underline" @click="router.push(`/api/r/${r.id}`)"><Method :method="r.method" /><span class="truncate font-medium">{{ titleOf(r) }}</span></button>
                <span class="min-w-0 flex-1 truncate text-right text-[12.5px] text-muted-foreground">{{ states.get(r.id) === "ok" || states.get(r.id) === "bad" ? why(r) : "" }}</span>
                <span v-if="(states.get(r.id) === 'ok' || states.get(r.id) === 'bad') && api.answers.get(r.id)?.exchange" class="w-28 shrink-0 text-right font-mono text-[12px] text-muted-foreground">{{ api.answers.get(r.id)?.exchange?.status }} · {{ millis(api.answers.get(r.id)?.exchange?.timing.total ?? 0) }}</span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </template>
    <EmptyState v-else-if="api.ready.value" page title="This collection is not here any more" description="It was removed."><Button variant="outline" @click="router.replace('/api')">Back to the API area</Button></EmptyState>
    <Dialogs />
  </div>
</template>
