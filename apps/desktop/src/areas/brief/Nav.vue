<script setup lang="ts">
import { FileText, LayoutDashboard, NotebookPen, PenTool, Plus } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";

import NavSearch from "@/areas/vault/components/NavSearch.vue";
import { countOf } from "@/areas/tasks/lib/task";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";

import { documentsOf, drawingsOf, notesOf } from "./lib/files";
import { useProjects, type Project } from "./useProjects";

/** The projects, and what is in the brief of the open one. */
const { projects, withBrief } = useProjects();
const route = useRoute();
const words = ref("");
const fits = (p: Project): boolean => p.name.toLowerCase().includes(words.value.trim().toLowerCase());
const mine = computed(() => withBrief.value.filter(fits));
const others = computed(() => projects.value.filter((p) => !withBrief.value.includes(p) && fits(p)));
const here = computed(() => String(route.params.name ?? ""));
const item = computed(() => String(route.params.item ?? ""));
const to = (id: string, path = ""): string => `/brief/${encodeURIComponent(id)}${path ? `/${path}` : ""}`;
const MOST = 8;
const inside = (p: Project): { path: string; title: string; icon: typeof FileText }[] => {
  const pieces = p.brief?.pieces ?? [];
  return [
    ...drawingsOf(pieces).slice(0, MOST).map((d) => ({ path: d.path, title: d.title, icon: PenTool })),
    ...notesOf(pieces).slice(0, MOST).map((n) => ({ path: n.path, title: n.title, icon: NotebookPen })),
    ...documentsOf(pieces).slice(0, MOST).map((d) => ({ path: d.path, title: d.title, icon: FileText })),
  ];
};
const ROW = "flex items-center gap-2 border-l-[3px] border-transparent pr-4 text-[13.5px] hover:bg-accent/60";
</script>

<template>
  <NavPanel title="Brief">
    <template #header-end><RouterLink to="/brief?new=1" class="grid size-7 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="New brief" title="New brief" data-testid="nav-new-brief"><Plus class="size-4" /></RouterLink></template>
    <template v-if="projects.length > 8" #search><NavSearch v-model="words" placeholder="Find a project" label="Find a project" /></template>
    <NavGroup :items="[{ to: '/brief', label: 'All the briefs', icon: LayoutDashboard, exact: true }]" />
    <template v-if="mine.length">
      <p class="eyebrow px-5 pb-1.5 pt-5">Projects</p>
      <ul>
        <li v-for="p in mine" :key="p.id">
          <RouterLink :to="to(p.id)" class="h-9 pl-[17px]" :class="[ROW, here === p.id ? 'font-semibold' : 'text-muted-foreground', here === p.id && !item && '!border-live bg-selected']"><span class="min-w-0 flex-1 truncate">{{ p.name }}</span><span v-if="p.work.length" class="shrink-0 font-mono text-[11px] font-normal text-faint" :title="`${countOf(p.work).done} of ${p.work.length} done`">{{ countOf(p.work).done }}/{{ p.work.length }}</span></RouterLink>
          <ul v-if="here === p.id" class="pb-1.5">
            <li v-for="i in inside(p)" :key="i.path"><RouterLink :to="to(p.id, i.path)" class="h-8 pl-7" :class="[ROW, item === i.path ? '!border-live bg-selected font-medium' : 'text-muted-foreground']"><component :is="i.icon" class="size-3.5 shrink-0 text-faint" /><span class="min-w-0 flex-1 truncate">{{ i.title }}</span></RouterLink></li>
          </ul>
        </li>
      </ul>
    </template>
    <template v-if="others.length">
      <p class="eyebrow px-5 pb-1.5 pt-5">Without a brief</p>
      <ul><li v-for="p in others" :key="p.id"><RouterLink :to="to(p.id)" class="h-8 pl-[17px] text-muted-foreground" :class="[ROW, here === p.id && '!border-live bg-selected font-medium !text-foreground']"><span class="min-w-0 flex-1 truncate">{{ p.name }}</span></RouterLink></li></ul>
    </template>
  </NavPanel>
</template>
