<script setup lang="ts">
import { ArrowRight, BookOpenText, Search, TriangleAlert } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import { gist } from "@/areas/brief/lib/files";
import PageHeader from "@/components/PageHeader.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { SiteEntry } from "@/ipc/types";
import { humaniseAgo } from "@/lib/utils";

import { search } from "../lib/search";
import { front } from "../lib/tree";
import { useDocsStore } from "../store";
import { pagesIn, useAllDocs } from "../useDocs";

/** The docs of every project, and a search over all of them. */
const router = useRouter();
const { sites, withDocs, ready } = useAllDocs();
const { docs, git } = useDocsStore();
const others = computed(() => sites.value.filter((s) => !withDocs.value.includes(s)));
const words = ref("");
const all = computed(() => withDocs.value.flatMap((s) => pagesIn(docs[s.name]).map((p) => ({ site: s.name, id: p.id, path: `${s.name}/${p.path}`, title: p.title, text: p.text }))));
const found = computed(() => search(all.value, words.value));
const about = (s: SiteEntry): string => gist(front(docs[s.name]?.pages.find((p) => p.path === "README.md")?.text ?? "").body, 170);
const last = (s: SiteEntry): number => Math.max(0, ...pagesIn(docs[s.name]).map((p) => p.changed));
const mine = computed(() => [...withDocs.value].sort((a, b) => last(b) - last(a)));
const count = (s: SiteEntry): string => {
  const n = pagesIn(docs[s.name]).length;
  const open = git[s.name]?.changed.length ?? 0;
  return [`${n} ${n === 1 ? "page" : "pages"}`, open ? `${open} to commit` : ""].filter(Boolean).join(", ");
};
const behind = (s: SiteEntry): number => Object.keys(git[s.name]?.behind ?? {}).length;
const go = (site: string, id = "", at = ""): void => void router.push({ path: `/docs/${encodeURIComponent(site)}${id ? `/${id}` : ""}`, query: at ? { at } : {} });
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Docs" docs="/guide/docs" />
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto" data-testid="docs-home">
      <div class="mx-auto max-w-[1080px] px-7 pb-16 pt-6">
        <div v-if="!ready && !mine.length" class="flex justify-center py-24"><Spinner class="size-5 text-muted-foreground" /></div>
        <template v-else>
          <div v-if="!mine.length" class="mb-8 max-w-xl">
            <BookOpenText class="size-8 text-brand" aria-hidden="true" />
            <h2 class="mt-4 text-[22px] font-bold leading-tight">How it works, written once for everybody</h2>
            <p class="mt-2.5 text-[14.5px] leading-relaxed text-muted-foreground">Pages about each project, in a tree, committed with its code. Who joins reads them, and so do Claude Code, Codex and Cursor before they change something.</p>
          </div>
          <div v-else class="relative mb-6"><Search class="pointer-events-none absolute left-3.5 top-3.5 size-4 text-faint" /><Input v-model="words" class="h-11 pl-10 text-[15px]" placeholder="Search the docs of every project" aria-label="Search the docs of every project" data-testid="docs-search" @keydown.enter="found[0] && go(found[0].page.site, found[0].page.id, found[0].anchor)" @keydown.esc="words = ''" /></div>
          <div v-if="words.trim()" class="divide-y border bg-card" data-testid="docs-results">
            <button v-for="f in found" :key="f.path" type="button" class="block w-full px-5 py-3.5 text-left hover:bg-accent/60" @click="go(f.page.site, f.page.id, f.anchor)"><span class="flex items-baseline gap-2.5"><span class="truncate text-[14.5px] font-semibold">{{ f.title }}</span><span class="shrink-0 text-xs text-faint">{{ f.page.site }}</span></span><span class="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{{ f.excerpt }}</span></button>
            <p v-if="!found.length" class="px-5 py-8 text-center text-[13.5px] text-muted-foreground">No page says "{{ words.trim() }}".</p>
          </div>
          <template v-else>
            <div v-if="mine.length" class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
              <button v-for="s in mine" :key="s.name" type="button" class="flex min-h-[150px] flex-col border bg-card p-5 text-left hover:border-brand" data-testid="docs-card" @click="go(s.name)">
                <span class="flex w-full items-baseline gap-3"><span class="min-w-0 flex-1 truncate text-[16px] font-bold">{{ s.name }}</span><span v-if="last(s)" class="shrink-0 text-xs text-faint">{{ humaniseAgo(last(s) / 1000) }}</span></span>
                <span class="mt-1.5 line-clamp-3 flex-1 text-[13.5px] leading-relaxed text-muted-foreground">{{ about(s) || "Nothing written yet." }}</span>
                <span class="mt-4 flex w-full items-center gap-3 text-xs text-muted-foreground"><span class="min-w-0 flex-1 truncate">{{ count(s) }}</span><span v-if="behind(s)" class="flex shrink-0 items-center gap-1.5 text-warning" title="The code they talk about changed after them"><TriangleAlert class="size-3.5" />{{ behind(s) }} may be old</span></span>
              </button>
            </div>
            <template v-if="others.length">
              <h2 class="mb-2.5 mt-10 text-[15px] font-semibold">Write those of another site</h2>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] border-l border-t"><button v-for="s in others" :key="s.name" type="button" class="group flex h-11 items-center gap-2 border-b border-r bg-card px-4 text-left text-[13.5px] hover:bg-accent/60" @click="go(s.name)"><span class="min-w-0 flex-1 truncate">{{ s.name }}</span><ArrowRight class="size-4 text-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" /></button></div>
            </template>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>
