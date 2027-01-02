<script setup lang="ts">
import { Check, ChevronsUpDown, Plus } from "lucide-vue-next";
import { computed, ref } from "vue";

import EngineMark from "@/areas/vault/db/EngineMark.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import type { Source } from "./sources";

/** Which database the tab shows: the site's own, any other of this computer, or
 *  a saved connection. */
const props = defineProps<{ sources: readonly Source[]; picked: Source | null }>();
defineEmits<{ pick: [source: Source]; create: [] }>();

const words = ref("");
const groups = computed(() => {
  const wanted = words.value.trim().toLowerCase();
  const found = props.sources.filter((s) => `${s.label} ${s.detail}`.toLowerCase().includes(wanted));
  return [
    { id: "site", label: "Of this site" },
    { id: "here", label: "On this computer" },
    { id: "saved", label: "Saved connections" },
  ]
    .map((g) => ({ ...g, items: found.filter((s) => s.group === g.id) }))
    .filter((g) => g.items.length);
});
</script>

<template>
  <DropdownMenu @update:open="words = ''">
    <DropdownMenuTrigger as-child>
      <button type="button" class="flex h-7 min-w-0 shrink-0 items-center gap-2 px-1.5 hover:bg-secondary data-[state=open]:bg-secondary" title="Another database" data-testid="database-source">
        <EngineMark v-if="picked" :engine="picked.engine" class="size-5 text-[9px]" />
        <span class="max-w-[220px] truncate text-[13px] font-semibold">{{ picked?.label ?? "Choose a database" }}</span>
        <ChevronsUpDown class="size-3.5 shrink-0 text-faint" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="w-[300px]">
      <input v-if="sources.length > 8" v-model="words" class="mb-1 h-8 w-full border-b bg-transparent px-2 text-[13px] outline-none" placeholder="Find a database" aria-label="Find a database" @keydown.stop />
      <div class="scrollbar-slim max-h-[56vh] overflow-y-auto">
        <template v-for="g in groups" :key="g.id">
          <p class="eyebrow px-2 pb-1 pt-2">{{ g.label }}</p>
          <DropdownMenuItem v-for="s in g.items" :key="s.id" class="gap-2.5 text-[13px]" @select="$emit('pick', s)">
            <EngineMark :engine="s.engine" class="size-6 text-[10px]" />
            <span class="min-w-0 flex-1"><span class="block truncate font-medium leading-tight">{{ s.label }}</span><span class="block truncate font-mono text-[11px] text-muted-foreground">{{ s.detail }}</span></span>
            <span v-if="s.service && s.service.state !== 'running'" class="text-[11px] text-faint">stopped</span>
            <Check v-if="s.id === picked?.id" class="size-3.5 text-brand" />
          </DropdownMenuItem>
        </template>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem class="text-[13px]" @select="$emit('create')"><Plus class="size-3.5" />New connection</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
