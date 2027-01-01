<script setup lang="ts">
import { ChevronRight, FolderOpen, ImagePlus, Images, Scissors, Shrink } from "lucide-vue-next";
import { onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { siteHost } from "@/lib/siteUrl";

import { tools, type Tab } from "../tools";
import { useDrop, usePaste } from "../useDrop";
import { useOpen } from "../useOpen";

/** Where pictures come in from. */
const route = useRoute();
const router = useRouter();
const { one, paths, pasted, choose } = useOpen();
const { sites, tld } = useSites();
const { over } = useDrop((p) => void paths(p));
usePaste((b, n) => void pasted(b, n));

const opening = ref(false);
/** From the files of a site: `?site=&path=`. */
async function arrive(): Promise<void> {
  const { site, path } = route.query;
  if (typeof path !== "string" || !path) return;
  opening.value = true;
  await one({ site: typeof site === "string" && site ? site : null, path });
  opening.value = false;
}
onMounted(arrive);
watch(() => route.query, arrive);

async function start(tab: Tab): Promise<void> {
  await choose();
  if (route.path.startsWith("/images/edit")) tools.tab = tab;
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Images" docs="/guide/images" />
    <div class="min-h-0 flex-1 overflow-y-auto px-6 py-8">
      <div v-if="opening" class="flex h-full items-center justify-center gap-3 text-[14px] text-muted-foreground"><Spinner class="size-4" />Opening the picture</div>
      <div v-else class="mx-auto flex max-w-4xl flex-col gap-10">
        <section class="flex flex-col items-center border-2 border-dashed px-8 py-14 text-center transition-colors" :class="over ? 'border-live bg-selected' : 'border-input bg-card'" data-testid="drop">
          <ImagePlus class="size-9 text-brand" aria-hidden="true" />
          <h2 class="mt-4 font-display text-[22px] font-semibold">{{ over ? "Let it go" : "Drop a picture here" }}</h2>
          <p class="mt-1.5 max-w-md text-[14px] text-muted-foreground">Or paste one you copied. Many together, or a whole folder, are made lighter all at once. They never leave this computer.</p>
          <div class="mt-6 flex flex-wrap justify-center gap-2"><Button data-testid="choose" @click="choose()"><FolderOpen />Choose a picture</Button><Button variant="outline" @click="start('cut')"><Scissors />Remove a background</Button><Button variant="outline" data-testid="many" @click="choose(true)"><Shrink />Make many lighter</Button></div>
        </section>
        <section v-if="sites.length">
          <h2 class="mb-2" :class="SECTION_LABEL">The pictures of your sites</h2>
          <ul class="divide-y" :class="CARD"><li v-for="s in sites" :key="s.name"><button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/50" :data-testid="`site-${s.name}`" @click="router.push(`/images/site/${s.name}`)"><Images class="size-4 text-muted-foreground" aria-hidden="true" /><span class="min-w-0 flex-1 truncate text-[14px]">{{ siteHost(s, tld) }}</span><ChevronRight class="size-4 text-faint" /></button></li></ul>
        </section>
      </div>
    </div>
  </div>
</template>
