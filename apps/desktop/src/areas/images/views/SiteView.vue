<script setup lang="ts">
import { Check, ImageOff, RefreshCw, Shrink, Trash2 } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import { bytes } from "@/areas/toolbox/lib/words";
import NavSearch from "@/areas/vault/components/NavSearch.vue";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { siteHost } from "@/lib/siteUrl";

import { trash, type Found } from "../backend";
import { baseOf, isCopyOfWordPress } from "../lib/files";
import { batch, useAssets } from "../store";
import Thumb from "../ui/Thumb.vue";
import { useOpen } from "../useOpen";

/** Every picture of a site, the heavy ones first. */
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { one } = useOpen();
const { looked, look } = useAssets();
const { sites, tld } = useSites();

const name = computed(() => String(route.params.name ?? ""));
const site = computed(() => sites.value.find((s) => s.name === name.value) ?? null);
const problem = ref("");
const looking = ref(false);
async function refresh(): Promise<void> {
  looking.value = true;
  try {
    await look(name.value);
    problem.value = "";
  } catch (e) {
    problem.value = (e as IpcError).message;
  }
  looking.value = false;
}

/** Worth making lighter: a page with three of these is already slow. */
const HEAVY = 300 * 1024;
type Order = "size" | "at" | "path";
const order = ref<Order>("size");
const only = ref("all");
const words = ref("");
const copies = ref(false);
const chosen = ref(new Set<string>());
const SOME = 240;
const shown = ref(SOME);
watch(
  name,
  () => {
    [chosen.value, words.value, only.value, shown.value] = [new Set(), "", "all", SOME];
    void refresh();
  },
  { immediate: true },
);
watch([words, only, order], () => (shown.value = SOME));

const all = computed(() => looked.get(name.value)?.pictures ?? null);
const paths = computed(() => new Set((all.value ?? []).map((p) => p.path)));
const made = computed(() => new Set((all.value ?? []).filter((p) => isCopyOfWordPress(p.path, paths.value)).map((p) => p.path)));
const mine = computed(() => (all.value ?? []).filter((p) => copies.value || !made.value.has(p.path)));
const heavy = computed(() => mine.value.filter((p) => p.size > HEAVY));
const list = computed(() => {
  const typed = words.value.trim().toLowerCase();
  return (only.value === "heavy" ? heavy.value : mine.value).filter((p) => p.path.toLowerCase().includes(typed)).sort((a, b) => (order.value === "path" ? a.path.localeCompare(b.path) : b[order.value] - a[order.value]));
});
const weight = (of: readonly Found[]): number => of.reduce((sum, p) => sum + p.size, 0);
const picked = computed(() => (all.value ?? []).filter((p) => chosen.value.has(p.path)));
function choose(path: string): void {
  const next = new Set(chosen.value);
  if (!next.delete(path)) next.add(path);
  chosen.value = next;
}
function lighter(of: readonly Found[]): void {
  batch.value = of.map((p) => ({ place: { site: name.value, path: p.path }, weight: p.size, size: p.width && p.height ? { width: p.width, height: p.height } : null }));
  void router.push("/images/many");
}
const removing = ref(false);
async function remove(): Promise<void> {
  for (const p of picked.value)
    try {
      await trash({ site: name.value, path: p.path });
    } catch (e) {
      toast.error(`Couldn't remove ${baseOf(p.path)}`, (e as IpcError).message);
    }
  chosen.value = new Set();
  await refresh();
}
const ORDERS: { value: Order; label: string }[] = [{ value: "size", label: "Heaviest first" }, { value: "at", label: "Newest first" }, { value: "path", label: "By name" }];
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="site ? siteHost(site, tld) : name">
      <template #actions><Button variant="ghost" size="icon" class="size-8" :disabled="looking" aria-label="Look again" title="Look again" @click="refresh"><RefreshCw :class="looking && 'animate-spin'" /></Button><Button variant="outline" size="sm" @click="router.push(`/sites/${name}`)">Open the site's page</Button></template>
    </PageHeader>
    <InfoBanner v-if="problem" variant="destructive" class="m-6">{{ problem }}</InfoBanner>
    <div v-if="!all && !problem" class="grid flex-1 place-items-center"><Spinner class="size-5 text-brand" /></div>
    <EmptyState v-else-if="all && !all.length" page :icon="ImageOff" title="This site has no pictures" description="Those of its packages are not shown." />
    <template v-else-if="all">
      <div class="flex shrink-0 flex-wrap items-center gap-3 border-b px-6 py-3">
        <NavSearch v-model="words" class="w-56" placeholder="Find a picture" label="Find a picture" />
        <SegmentedControl v-model="only" aria-label="Which ones" :options="[{ value: 'all', label: 'All', count: mine.length }, { value: 'heavy', label: 'Heavy', count: heavy.length, countTone: 'warning' }]" />
        <Select v-model="order" :options="ORDERS" aria-label="In what order" />
        <label v-if="made.size" class="flex items-center gap-2 text-[13px] text-muted-foreground"><input v-model="copies" type="checkbox" class="accent-[hsl(var(--brand))]" />With the {{ made.size }} sizes WordPress made</label>
        <span class="flex-1" />
        <template v-if="picked.length"><span class="text-[13px] text-muted-foreground">{{ picked.length }} chosen, {{ bytes(weight(picked)) }}</span><Button variant="outline" size="sm" aria-label="Move them to the trash" @click="removing = true"><Trash2 /></Button><Button variant="ghost" size="sm" @click="chosen = new Set()">None</Button><Button size="sm" data-testid="lighter" @click="lighter(picked)"><Shrink />Make them lighter</Button></template>
        <Button v-else-if="heavy.length" size="sm" data-testid="all-heavy" @click="lighter(heavy)"><Shrink />Make {{ heavy.length === 1 ? "the heavy one" : `${heavy.length} heavy ones` }} lighter</Button>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <ul class="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-4">
          <li v-for="p in list.slice(0, shown)" :key="p.path" class="group relative">
            <button type="button" class="block w-full text-left" :title="p.path" :data-testid="`picture-${p.path}`" @click="chosen.size ? choose(p.path) : one({ site: name, path: p.path })">
              <span class="block aspect-[4/3] border" :class="chosen.has(p.path) && 'outline outline-2 outline-live'"><Thumb :place="{ site: name, path: p.path }" :at="p.at" /></span>
              <span class="mt-1.5 block truncate text-[13px] font-medium">{{ baseOf(p.path) }}</span>
              <span class="flex gap-2 font-mono text-[11.5px] text-muted-foreground"><span :class="p.size > HEAVY && 'font-semibold text-warning'">{{ bytes(p.size) }}</span><span v-if="p.width">{{ p.width }}×{{ p.height }}</span></span>
            </button>
            <button type="button" role="checkbox" :aria-checked="chosen.has(p.path)" :aria-label="`Choose ${baseOf(p.path)}`" class="absolute left-2 top-2 grid size-5 place-items-center border bg-background opacity-0 focus-visible:opacity-100 group-hover:opacity-100 aria-checked:border-live aria-checked:bg-live aria-checked:text-[#14201A]" :class="{ '!opacity-100': chosen.size }" @click="choose(p.path)"><Check v-if="chosen.has(p.path)" class="size-3.5" /></button>
          </li>
        </ul>
        <p v-if="!list.length" class="py-10 text-center text-[14px] text-muted-foreground">{{ words ? "No picture has these words." : "None is over 300 KB." }}</p>
        <Button v-if="list.length > shown" variant="outline" class="mx-auto mt-6 flex" @click="shown += SOME">Show more, of {{ list.length }}</Button>
      </div>
    </template>
    <ConfirmDialog v-model:open="removing" :title="`Move ${picked.length === 1 ? 'it' : `${picked.length} pictures`} to the trash?`" confirm-label="Move to the trash" tone="danger" :icon="Trash2" @confirm="remove">The pages that show {{ picked.length === 1 ? "it" : "them" }} will have a hole. They can be taken out of the trash again.</ConfirmDialog>
  </div>
</template>
