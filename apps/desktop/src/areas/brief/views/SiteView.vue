<script setup lang="ts">
import { ref } from "vue";

import type { SiteEntry } from "@/ipc/types";

import { useProject } from "../useProjects";
import Workspace from "../Workspace.vue";

/** The brief in the page of a site. */
const props = defineProps<{ site: SiteEntry; url: string; goTo?: { path: string } | null }>();
const emit = defineEmits<{ go: [tab: string, query?: Record<string, string>]; arrived: [] }>();
const project = useProject(() => props.site.name, () => props.site, () => props.url);
const item = ref<string | null>(props.goTo?.path ?? null);
if (props.goTo) emit("arrived");
</script>

<template>
  <Workspace v-if="project" :project="project" :item="item" @open="item = $event" @board="(task) => emit('go', 'tasks', task ? { path: task } : {})" @gone="item = null" />
</template>
