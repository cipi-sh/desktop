<script setup lang="ts">
import { ref } from "vue";

import type { SiteEntry } from "@/ipc/types";

import Workspace from "../Workspace.vue";

/** The docs in the page of a site. */
const props = defineProps<{ site: SiteEntry; url: string; goTo?: { path: string } | null }>();
const emit = defineEmits<{ go: [tab: string, query?: Record<string, string>]; arrived: [] }>();
const at = ref<{ id: string; anchor?: string }>({ id: props.goTo?.path ?? "" });
if (props.goTo) emit("arrived");
</script>

<template>
  <Workspace tree :site="site" :url="url" :page="at.id" :anchor="at.anchor" @open="(id, anchor) => (at = { id, anchor })" @code="(path, line) => emit('go', 'code', { path, ...(line ? { line: String(line) } : {}) })" />
</template>
