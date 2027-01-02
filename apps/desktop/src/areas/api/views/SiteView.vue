<script setup lang="ts">
import { ArrowRight, Download, Play, Plus, RefreshCw } from "lucide-vue-next";
import { computed, onMounted } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { AREA_ICONS } from "@/lib/pageIcons";
import type { SiteEntry } from "@/ipc/types";

import { countRequests, newCollection, requestsOf } from "../lib/model";
import { dialogs, unfold } from "../state";
import { lookAt, siteApis, useApi } from "../store";
import Dialogs from "../ui/Dialogs.vue";
import FoundRow from "../ui/FoundRow.vue";

/** The API of one site: what was found in it, and its collections. */
const props = defineProps<{ site: SiteEntry; url: string }>();
const api = useApi();
const router = useRouter();

const apis = computed(() => siteApis(props.site.name));
const looking = computed(() => apis.value?.state !== "done");
const mine = computed(() => api.workspace.collections.filter((c) => c.site === props.site.name));
/** Those found that are not a collection yet, or have a newer version. */
const fresh = computed(() => (apis.value?.found ?? []).filter((f) => !mine.value.some((c) => c.source?.from === f.from && (f.type !== "openapi" || c.source.version === f.version))));
onMounted(() => void lookAt(props.site, props.url));

function start(): void {
  const c = mine.value[0] ?? api.addCollection(newCollection(props.site.name, { site: props.site.name, variables: [{ name: "base_url", value: props.url.replace(/\/$/, ""), secret: false }] }));
  unfold(c.id, true);
  void router.push(`/api/r/${api.addRequest(c.items, { url: "{{base_url}}/" }).id}`);
}
const last = (id: string): string => {
  const c = mine.value.find((m) => m.id === id);
  const sent = c ? [...requestsOf(c.items)].filter((r) => api.answers.has(r.id)).length : 0;
  return sent ? `, ${sent} sent` : "";
};
</script>

<template>
  <div class="min-h-0 overflow-y-auto">
    <EmptyState v-if="!looking && !apis?.found.length && !mine.length" page :icon="AREA_ICONS.api" title="No API was recognised here" :description="site.framework === 'laravel' ? 'Cipi looks for an OpenAPI file (Scramble, L5-Swagger, Scribe) and for routes/api.php. You can still write requests to this site.' : 'Cipi looks for an OpenAPI or Swagger file. You can still write requests to this site.'">
      <div class="flex gap-2"><Button data-testid="site-request" @click="start"><Plus />New request</Button><Button variant="outline" @click="dialogs.bring = ''"><Download />Import a file</Button></div>
    </EmptyState>
    <div v-else class="mx-auto flex max-w-4xl flex-col gap-7 px-6 py-6">
      <section v-if="mine.length">
        <div class="mb-2 flex h-7 items-center"><h2 class="flex-1" :class="SECTION_LABEL">Collections</h2><Button variant="ghost" size="sm" class="h-7 text-muted-foreground" @click="start"><Plus />New request</Button></div>
        <ul class="divide-y" :class="CARD"><li v-for="c in mine" :key="c.id" class="flex items-center gap-3 px-4 py-3"><div class="min-w-0 flex-1"><p class="truncate text-[14px] font-medium">{{ c.name }}</p><p class="text-[13px] text-muted-foreground">{{ countRequests(c.items) }} requests{{ last(c.id) }}</p></div><Button variant="outline" size="sm" @click="router.push(`/api/c/${c.id}?tab=run`)"><Play />Run</Button><Button size="sm" @click="router.push(`/api/c/${c.id}`)">Open<ArrowRight /></Button></li></ul>
      </section>
      <section v-if="looking || fresh.length || !mine.length">
        <div class="mb-2 flex h-7 items-center gap-3"><h2 class="flex-1" :class="SECTION_LABEL">Found in this site</h2><span v-if="looking" class="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Spinner class="size-3.5" />Looking</span><Button v-else variant="ghost" size="sm" class="h-7 text-muted-foreground" @click="lookAt(site, url, true)"><RefreshCw />Look again</Button></div>
        <div v-if="fresh.length" class="divide-y" :class="CARD"><FoundRow v-for="f in fresh" :key="f.from" :found="f" /></div>
      </section>
    </div>
    <Dialogs />
  </div>
</template>
