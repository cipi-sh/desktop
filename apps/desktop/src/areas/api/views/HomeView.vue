<script setup lang="ts">
import { Braces, Download, Plus, RefreshCw, Search } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import { millis } from "@/areas/toolbox/lib/words";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { humaniseAgo } from "@/lib/utils";

import { read } from "../lib/bring";
import { discover, type Found } from "../lib/discover";
import { newCollection, titleOf } from "../lib/model";
import { dialogs, query, renaming, unfold, wanted } from "../state";
import { lookAt, reachOf, siteApis, useApi } from "../store";
import Dialogs from "../ui/Dialogs.vue";
import EnvironmentPicker from "../ui/EnvironmentPicker.vue";
import FoundRow from "../ui/FoundRow.vue";
import Method from "../ui/Method.vue";

/** The APIs of the user's own sites, found without being asked for, and a
 *  place to put the address of any other. */
const api = useApi();
const router = useRouter();
const { sites, urlOf, ready } = useSites();

const AT_ONCE = 3;
async function look(again = false): Promise<void> {
  await ready;
  const queue = [...sites.value];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let site = queue.shift(); site; site = queue.shift()) await lookAt(site, urlOf(site), again);
  }));
}
const found = computed(() => sites.value.flatMap((s) => (siteApis(s.name)?.found ?? []).map((f) => ({ site: s.name, found: f }))));
const looking = computed(() => sites.value.filter((s) => siteApis(s.name)?.state !== "done").length);

// ── any address ──
const typed = ref("");
const state = ref<"" | "looking" | "done">("");
const there = shallowRef<Found[]>([]);
async function ask(): Promise<void> {
  const what = typed.value.trim();
  if (!what) return;
  const got = await read(what, "").catch(() => null);
  if (got?.kind !== "address") return void (dialogs.bring = what);
  state.value = "looking";
  there.value = await discover(got.url, reachOf(null)).catch(() => []);
  state.value = "done";
}

function createRequest(): void {
  void router.push(`/api/r/${api.addRequest(null).id}`);
}
function createCollection(): void {
  const made = api.addCollection(newCollection("New collection"));
  unfold(made.id, true);
  void router.push(`/api/c/${made.id}?tab=settings`);
  renaming.value = made.id;
}
const lately = computed(() => api.sent.value.map((s) => ({ ...s, request: api.requestOf(s.id) })).slice(0, 8));
function again(s: (typeof lately.value)[number]): void {
  void router.push(`/api/r/${(s.request ?? api.addRequest(null, { method: s.method, url: s.url })).id}`);
}

let clear: () => void = () => {};
onMounted(() => {
  void look();
  clear = registerViewActions({ find: () => ((query.value = ""), wanted.value++), create: createRequest });
});
onBeforeUnmount(() => clear());
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="API" docs="/guide/api">
      <template #actions><EnvironmentPicker /><Button size="sm" data-testid="new-request" @click="createRequest"><Plus />New request</Button></template>
    </PageHeader>
    <div class="min-h-0 flex-1 overflow-y-auto px-6 py-6">
      <div class="mx-auto flex max-w-4xl flex-col gap-8">
        <InfoBanner v-if="api.problem.value" variant="destructive">{{ api.problem.value.message }} <button type="button" class="underline" @click="api.retry()">Try again</button></InfoBanner>
        <InfoBanner v-else-if="api.locked.value" variant="warning">The tokens and passwords of the requests could not be read: {{ api.locked.value }} They are still kept; open Cipi again to read them.</InfoBanner>

        <section>
          <form class="flex h-11 items-stretch border border-input bg-card focus-within:ring-1 focus-within:ring-ring" @submit.prevent="ask">
            <Search class="ml-3.5 size-4 shrink-0 self-center text-faint" aria-hidden="true" />
            <input v-model="typed" class="min-w-0 flex-1 bg-transparent px-3 text-[14px] placeholder:text-faint focus-visible:outline-none" placeholder="An address, a curl command, an OpenAPI file or a Postman collection" aria-label="Find or import an API" spellcheck="false" autocapitalize="off" data-testid="ask" @input="state = ''" />
            <Button class="h-full rounded-none" :disabled="!typed.trim() || state === 'looking'"><Spinner v-if="state === 'looking'" class="size-4" />Find</Button>
          </form>
          <div v-if="state === 'done'" class="mt-3">
            <div v-if="there.length" class="divide-y" :class="CARD"><FoundRow v-for="f in there" :key="f.from" :found="f" /></div>
            <p v-else class="text-[13px] text-muted-foreground">No description of an API was found there. If its documentation has an address of its own, try that one.</p>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" class="text-muted-foreground" @click="createCollection"><Braces />New collection</Button>
            <Button variant="ghost" size="sm" class="text-muted-foreground" data-testid="import" @click="dialogs.bring = ''"><Download />Import a file</Button>
          </div>
        </section>

        <section>
          <div class="mb-2 flex h-7 items-center gap-3">
            <h2 class="flex-1" :class="SECTION_LABEL">Found in your sites</h2>
            <span v-if="looking" class="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Spinner class="size-3.5" />Looking at {{ looking }} {{ looking === 1 ? "site" : "sites" }}</span>
            <Button v-else variant="ghost" size="sm" class="h-7 text-muted-foreground" @click="look(true)"><RefreshCw />Look again</Button>
          </div>
          <div v-if="found.length" class="divide-y" :class="CARD"><FoundRow v-for="f in found" :key="f.site + f.found.from" :found="f.found" /></div>
          <p v-else-if="!looking" class="text-[13.5px] leading-relaxed text-muted-foreground">None of your sites has an API that Cipi can recognise. It looks for OpenAPI and Swagger files (Scramble, L5-Swagger, Scribe and the like), for the API of WordPress, and for the routes in <code class="font-mono text-[12.5px]">routes/api.php</code>.</p>
        </section>

        <section v-if="lately.length">
          <h2 class="mb-2" :class="SECTION_LABEL">Sent lately</h2>
          <ul class="divide-y" :class="CARD">
            <li v-for="s in lately" :key="s.id"><button type="button" class="flex w-full items-center gap-3 px-4 py-2 text-left text-[13px] hover:bg-accent/60" @click="again(s)"><Method :method="s.request?.method ?? s.method" /><span class="w-52 shrink-0 truncate font-medium">{{ s.request ? titleOf(s.request) : "" }}</span><span class="min-w-0 flex-1 truncate font-mono text-[12px] text-muted-foreground">{{ s.request?.url ?? s.url }}</span><span class="shrink-0 font-mono text-[12px]" :class="!s.status || s.status >= 400 ? 'text-destructive' : 'text-success'">{{ s.status ?? "no answer" }}</span><span class="w-14 shrink-0 text-right font-mono text-[12px] text-faint">{{ s.status ? millis(s.time) : "" }}</span><span class="w-28 shrink-0 text-right text-[12px] text-faint">{{ humaniseAgo(s.at / 1000) }}</span></button></li>
          </ul>
        </section>
      </div>
    </div>
    <Dialogs />
  </div>
</template>
