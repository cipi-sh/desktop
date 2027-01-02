<script setup lang="ts">
import { LayoutDashboard } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";

import { useProjects } from "@/areas/brief/useProjects";
import NavSearch from "@/areas/vault/components/NavSearch.vue";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";

import { countOf } from "./lib/task";

const { projects } = useProjects();
const route = useRoute();
const words = ref("");
const found = computed(() => projects.value.filter((p) => p.name.toLowerCase().includes(words.value.trim().toLowerCase())));
const groups = computed(() => [
  { label: "Projects", list: found.value.filter((p) => p.work.length) },
  { label: "Nothing to do yet", list: found.value.filter((p) => !p.work.length) },
].filter((g) => g.list.length));
</script>

<template>
  <NavPanel title="Tasks">
    <template v-if="projects.length > 8" #search><NavSearch v-model="words" placeholder="Find a project" label="Find a project" /></template>
    <NavGroup :items="[{ to: '/tasks', label: 'All the projects', icon: LayoutDashboard, exact: true }]" />
    <template v-for="g in groups" :key="g.label">
      <p class="eyebrow px-5 pb-1.5 pt-5">{{ g.label }}</p>
      <ul>
        <li v-for="p in g.list" :key="p.id">
          <RouterLink :to="`/tasks/${encodeURIComponent(p.id)}`" class="flex h-9 items-center gap-2 border-l-[3px] border-transparent pl-[17px] pr-4 text-[13.5px] hover:bg-accent/60" :class="route.params.name === p.id ? '!border-live bg-selected font-medium' : 'text-muted-foreground'" :aria-current="route.params.name === p.id ? 'page' : undefined"><span class="min-w-0 flex-1 truncate">{{ p.name }}</span><span v-if="countOf(p.work).review" class="bg-warning/15 px-1.5 text-[11px] font-semibold text-warning" :title="`${countOf(p.work).review} to check`">{{ countOf(p.work).review }}</span><span v-if="p.work.length" class="shrink-0 font-mono text-[11px] text-faint">{{ countOf(p.work).done }}/{{ p.work.length }}</span></RouterLink>
        </li>
      </ul>
    </template>
  </NavPanel>
</template>
