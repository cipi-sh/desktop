<script setup lang="ts">
import { ArrowRight, ListChecks } from "lucide-vue-next";
import { computed } from "vue";
import { useRouter } from "vue-router";

import { useProjects, type Project } from "@/areas/brief/useProjects";
import WorkBar from "@/areas/brief/ui/WorkBar.vue";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { countOf, inColumn, saidCounts } from "../lib/task";

/** What asks for you first, in every project. */
const router = useRouter();
const { projects, ready } = useProjects();
const at = (p: Project, task?: string): void => void router.push({ path: `/tasks/${encodeURIComponent(p.id)}`, query: task ? { task } : {} });
const busy = computed(() => projects.value.filter((p) => p.work.length));
type Row = { project: Project; path?: string; title: string; code: string };
const rowsOf = (status: "review" | "doing"): Row[] => busy.value.flatMap((p) => [
  ...inColumn(p.tasks, status).map((t): Row => ({ project: p, path: t.path, title: t.title, code: String(t.number) })),
  ...p.stories.filter((s) => s.status === status).map((s): Row => ({ project: p, title: s.title, code: s.code })),
]);
const groups = computed(() => [{ name: "To check", rows: rowsOf("review") }, { name: "In progress", rows: rowsOf("doing") }].filter((g) => g.rows.length));
const next = (p: Project): string => inColumn(p.tasks, "backlog")[0]?.title ?? p.stories.find((s) => s.status === "backlog")?.title ?? "";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Tasks" docs="/guide/tasks" />
    <div v-if="!ready && !busy.length" class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
    <EmptyState v-else-if="!busy.length" page :icon="ListChecks" title="Nothing to do yet" description="Choose a project from the list and add a task, or write a brief and let the assistant make them."><Button @click="router.push('/brief')">Go to Brief<ArrowRight /></Button></EmptyState>
    <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto" data-testid="tasks-home">
      <div class="mx-auto max-w-[1000px] space-y-8 px-7 pb-16 pt-6">
        <section v-for="g in groups" :key="g.name">
          <h2 class="mb-2.5 text-[15px] font-semibold">{{ g.name }} <span class="font-normal text-faint">{{ g.rows.length }}</span></h2>
          <div class="divide-y border bg-card">
            <button v-for="r in g.rows" :key="`${r.project.id}/${r.code}`" type="button" class="flex h-11 w-full items-center gap-4 px-4 text-left hover:bg-accent/50" @click="at(r.project, r.path)"><span class="w-14 shrink-0 font-mono text-[11.5px] text-faint">{{ r.code }}</span><span class="min-w-0 flex-1 truncate text-[14px] font-medium">{{ r.title }}</span><span class="shrink-0 text-[13px] text-muted-foreground">{{ r.project.name }}</span></button>
          </div>
        </section>
        <section>
          <h2 class="mb-2.5 text-[15px] font-semibold">Projects</h2>
          <div class="divide-y border bg-card">
            <button v-for="p in busy" :key="p.id" type="button" class="grid w-full grid-cols-[minmax(0,1fr)_150px_minmax(0,1.3fr)] items-center gap-6 px-4 py-3 text-left hover:bg-accent/50" @click="at(p)"><span class="truncate text-[14px] font-semibold">{{ p.name }}</span><WorkBar :work="p.work" /><span class="min-w-0"><span class="block truncate text-[13px]">{{ saidCounts(countOf(p.work)) }}</span><span v-if="next(p)" class="block truncate text-[12.5px] text-muted-foreground">Next: {{ next(p) }}</span></span></button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
