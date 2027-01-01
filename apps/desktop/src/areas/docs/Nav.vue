<script setup lang="ts">
import { ArrowLeft } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import NavSearch from "@/areas/vault/components/NavSearch.vue";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import { AREA_ICONS } from "@/lib/pageIcons";

import { search } from "./lib/search";
import PageTree from "./PageTree.vue";
import { pagesIn, useAllDocs, useProjectDocs } from "./useDocs";
import { useDocsStore } from "./store";

/** The projects; in one of them, its pages. */
const route = useRoute();
const router = useRouter();
const { sites, withDocs } = useAllDocs();
const { docs } = useDocsStore();
const name = computed(() => (route.name === "docs-project" ? String(route.params.name ?? "") : ""));
const page = computed(() => String(route.params.page ?? ""));
const { pages, groups } = useProjectDocs(() => name.value);
const words = ref("");
watch(name, () => (words.value = ""));
const to = (site: string, id = "", at = ""): string => `/docs/${encodeURIComponent(site)}${id ? `/${id}` : ""}${at ? `?at=${encodeURIComponent(at)}` : ""}`;
const everywhere = computed(() => [...pages.value.map((p) => ({ id: p.id, path: p.path, title: p.title, text: p.text })), ...groups.value.flatMap((g) => g.pages)]);
const found = computed(() => search(everywhere.value, words.value, 40));
const others = computed(() => sites.value.filter((s) => !withDocs.value.includes(s)));
const ROW = "flex h-9 items-center gap-2 border-l-[3px] border-transparent pl-[17px] pr-4 text-[13.5px] text-muted-foreground hover:bg-accent/60";
</script>

<template>
  <NavPanel :title="name || 'Docs'" :wide="!!name">
    <template v-if="name" #header-end><RouterLink to="/docs" class="grid size-7 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="All the docs" title="All the docs"><ArrowLeft class="size-4" /></RouterLink></template>
    <template v-if="name && docs[name]?.there" #search><NavSearch v-model="words" placeholder="Search these pages" label="Search these pages" @enter="found[0] && router.push(to(name, found[0].page.id, found[0].anchor))" /></template>
    <template v-if="!name">
      <NavGroup :items="[{ to: '/docs', label: 'All the docs', icon: AREA_ICONS.docs!, exact: true }]" />
      <template v-if="withDocs.length">
        <p class="eyebrow px-5 pb-1.5 pt-5">Projects</p>
        <RouterLink v-for="s in withDocs" :key="s.name" :to="to(s.name)" :class="ROW"><span class="min-w-0 flex-1 truncate">{{ s.name }}</span><span class="font-mono text-[11px] text-faint">{{ pagesIn(docs[s.name]).length }}</span></RouterLink>
      </template>
      <template v-if="others.length">
        <p class="eyebrow px-5 pb-1.5 pt-5">Without docs</p>
        <RouterLink v-for="s in others" :key="s.name" :to="to(s.name)" :class="[ROW, '!h-8']"><span class="min-w-0 flex-1 truncate">{{ s.name }}</span></RouterLink>
      </template>
    </template>
    <div v-else-if="words.trim()" class="pt-2" data-testid="docs-found">
      <RouterLink v-for="f in found" :key="f.page.id" :to="to(name, f.page.id, f.anchor)" class="block border-l-[3px] border-transparent py-2 pl-[17px] pr-4 hover:bg-accent/60" :class="page === f.page.id && '!border-live bg-selected'" data-nav-row><span class="block truncate text-[13.5px] font-medium">{{ f.title }}</span><span class="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{{ f.excerpt }}</span></RouterLink>
      <p v-if="!found.length" class="px-5 pt-3 text-[13px] text-muted-foreground">No page says that.</p>
    </div>
    <PageTree v-else-if="docs[name]?.there" class="pt-3" :site="name" :current="page" @open="router.push(to(name, $event))" />
    <template v-else>
      <p class="eyebrow px-5 pb-1.5 pt-5">Projects</p>
      <RouterLink v-for="s in sites" :key="s.name" :to="to(s.name)" :class="[ROW, '!h-8', name === s.name && '!border-live bg-selected font-medium !text-foreground']"><span class="min-w-0 flex-1 truncate">{{ s.name }}</span></RouterLink>
    </template>
  </NavPanel>
</template>
