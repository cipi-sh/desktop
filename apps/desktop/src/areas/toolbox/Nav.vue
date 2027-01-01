<script setup lang="ts">
import { LayoutGrid, Search, X } from "lucide-vue-next";
import { computed, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";

import { filterField } from "./lib/navFilter";
import { isPinned, pinnedTools } from "./lib/shelf";
import { findTools, GROUPS, type Tool, toolsOf } from "./tools";

const router = useRouter();
const words = ref("");
const field = ref<HTMLInputElement | null>(null);
const asField = { focus: () => field.value?.focus() };
filterField.value = asField;
onUnmounted(() => {
  if (filterField.value === asField) filterField.value = null;
});

const links = (tools: readonly Tool[]): { to: string; label: string; icon: Tool["icon"] }[] => tools.map((t) => ({ to: `/toolbox/${t.id}`, label: t.title, icon: t.icon }));
const filtering = computed(() => words.value.trim() !== "");
const found = computed(() => (filtering.value ? findTools(words.value) : []));
/** A pinned tool is on top and not again below: one row for each. */
const groups = computed(() => GROUPS.map((g) => ({ ...g, items: links(toolsOf(g.id).filter((t) => !isPinned(t.id))) })).filter((g) => g.items.length));
const pinned = computed(() => links(pinnedTools()));

function openFirst(): void {
  const [first] = found.value;
  if (!first) return;
  words.value = "";
  void router.push(`/toolbox/${first.id}`);
}

function clear(): void {
  if (words.value) words.value = "";
  else field.value?.blur();
}
</script>

<template>
  <NavPanel title="Toolbox">
    <div class="relative px-3 pt-3">
      <Search class="pointer-events-none absolute left-[21px] top-[21px] size-3.5 text-faint" aria-hidden="true" />
      <input
        ref="field"
        v-model="words"
        type="text"
        class="h-8 w-full border bg-background pl-8 pr-7 text-[13px] placeholder:text-faint"
        placeholder="Filter the tools"
        aria-label="Filter the tools"
        autocomplete="off"
        spellcheck="false"
        data-testid="nav-filter"
        @keydown.enter.prevent="openFirst"
        @keydown.esc.stop="clear"
      />
      <button v-if="filtering" type="button" class="absolute right-[15px] top-[18px] grid size-5 place-items-center text-faint hover:text-foreground" aria-label="Show all the tools" @click="words = ''"><X class="size-3.5" /></button>
    </div>
    <template v-if="filtering">
      <NavGroup v-if="found.length" :items="links(found)" />
      <p v-else class="px-5 pt-4 text-[13px] leading-relaxed text-muted-foreground">No tool has this name. Try what it works on, such as url or port.</p>
    </template>
    <template v-else>
      <NavGroup :items="[{ to: '/toolbox', label: 'All tools', icon: LayoutGrid, exact: true }]" />
      <NavGroup v-if="pinned.length" label="Pinned" :items="pinned" data-testid="nav-pinned-tools" />
      <NavGroup v-for="group in groups" :key="group.id" :label="group.title" :items="group.items" />
    </template>
  </NavPanel>
</template>
