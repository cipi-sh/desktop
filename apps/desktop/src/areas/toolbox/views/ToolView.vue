<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";

import { TOOLS } from "../tools";

/** The page of a tool: what it is for, what leaves this computer, the tool. */
const route = useRoute();
const router = useRouter();
const views = new Map(TOOLS.map((t) => [t.id, defineAsyncComponent(t.view)]));

const tool = computed(() => TOOLS.find((t) => t.id === route.params.tool));
watch(tool, (found) => {
  if (!found && route.name === "toolbox-tool") void router.replace("/toolbox");
}, { immediate: true });
</script>

<template>
  <div v-if="tool" class="flex h-full flex-col">
    <PageHeader :title="tool.title" docs="/guide/toolbox" />
    <main class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-5xl px-6 py-6">
        <p class="mb-5 text-[13px] leading-relaxed text-muted-foreground">
          {{ tool.hint }}.
          <span class="text-faint" data-testid="tool-sends">{{ tool.sends ?? "Nothing leaves this computer." }}</span>
        </p>
        <component :is="views.get(tool.id)" :key="tool.id" />
      </div>
    </main>
  </div>
</template>
