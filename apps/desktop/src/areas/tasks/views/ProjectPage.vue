<script setup lang="ts">
import { AppWindow, Lightbulb } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useBriefs } from "@/areas/brief/store";
import { entryOf, useProject } from "@/areas/brief/useProjects";
import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";

import Board from "../Board.vue";

/** The board of one project, from the list of this area. */
const route = useRoute();
const router = useRouter();
const { sites, urlOf, ready } = useSites();
const { loose, lookLoose } = useBriefs();
const name = computed(() => String(route.params.name ?? ""));
const entry = computed(() => {
  const free = loose.value.find((l) => l.site === name.value);
  return free ? entryOf(free) : (sites.value.find((s) => s.name === name.value) ?? null);
});
const project = useProject(() => name.value, () => entry.value, () => (entry.value && !name.value.startsWith("brief:") ? urlOf(entry.value) : ""));
const settled = ref(false);
onMounted(() => void Promise.allSettled([ready, lookLoose()]).then(() => (settled.value = true)));
const task = computed(() => (typeof route.query.task === "string" ? route.query.task : null));
const toBrief = (item?: string): void => void router.push(`/brief/${encodeURIComponent(name.value)}${item && item !== "BRIEF.md" ? `/${item.replace(/^(drawings\/.*)\.(md|json|png)$/, "$1")}` : ""}`);
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="project?.name ?? ''" docs="/guide/tasks">
      <template v-if="project" #actions><Button size="sm" variant="outline" @click="toBrief()"><Lightbulb />Brief</Button><Button v-if="!project.loose" size="sm" variant="outline" @click="router.push(`/sites/${name}`)"><AppWindow />Open the site's page</Button></template>
    </PageHeader>
    <Board v-if="project" :key="project.id" class="flex-1" :project="project" :task="task" @brief="toBrief" @opened="router.replace({ path: route.path })" />
    <EmptyState v-else-if="settled" page title="This project is not here any more" description="It was removed, or Cipi is not running."><Button variant="outline" @click="router.push('/tasks')">All the projects</Button></EmptyState>
  </div>
</template>
