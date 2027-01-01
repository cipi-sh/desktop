<script setup lang="ts">
import { useProject } from "@/areas/brief/useProjects";
import type { SiteEntry } from "@/ipc/types";

import Board from "../Board.vue";

/** The board in the page of a site. */
const props = defineProps<{ site: SiteEntry; url: string; goTo?: { path: string } | null }>();
const emit = defineEmits<{ go: [tab: string, query?: Record<string, string>]; arrived: [] }>();
const project = useProject(() => props.site.name, () => props.site, () => props.url);
</script>

<template>
  <Board v-if="project" :project="project" :task="goTo?.path" @brief="(item) => emit('go', 'brief', item ? { path: item } : {})" @opened="emit('arrived')" />
</template>
