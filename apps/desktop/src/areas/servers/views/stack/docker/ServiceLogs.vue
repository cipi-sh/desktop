<script setup lang="ts">
import { computed, ref } from "vue";

import Select from "@/components/ui/Select.vue";

import { segment } from "../../../api";
import type { DockerService } from "../../../lib/docker";
import LogViewer from "../../../ui/LogViewer.vue";
import { useServer } from "../../../useServer";

/** What a service wrote: every container of a project, or one. */
const props = defineProps<{ service: DockerService }>();
const { api } = useServer();
const only = ref("");
const boxes = computed(() => (props.service.kind === "project" ? (props.service.containers ?? []).map((c) => c.service) : []));
async function read(): Promise<string[]> {
  const said = await api.get<{ output?: string } | string>(`/docker/services/${segment(props.service.name)}/logs`, { query: { lines: 500, container: only.value || undefined } });
  return (typeof said === "string" ? said : (said.output ?? "")).split("\n").filter((line, i, all) => line !== "" || i < all.length - 1);
}
</script>

<template>
  <LogViewer :source="`${service.name}/${only}`" :title="only || service.name" :file="`${service.name}.log`" :read="read" height="24rem">
    <template v-if="boxes.length > 1" #picker>
      <Select v-model="only" aria-label="Container" :options="[{ value: '', label: 'Every container' }, ...boxes.map((b) => ({ value: b, label: b }))]" />
    </template>
  </LogViewer>
</template>
