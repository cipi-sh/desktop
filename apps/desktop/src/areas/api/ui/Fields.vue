<script setup lang="ts">
import type { FieldRow } from "../lib/spec/schema";

/** The fields of a body, one a line, as far in as they are. */
defineProps<{ rows: FieldRow[] }>();
</script>

<template>
  <ul class="divide-y border bg-card">
    <li v-for="f in rows" :key="f.path" class="flex gap-3 py-1.5 pr-3 text-[13px]" :style="{ paddingLeft: `${12 + f.depth * 16}px` }">
      <span class="w-44 shrink-0 truncate font-mono text-[12.5px]" :class="f.deprecated && 'line-through opacity-60'" :title="f.path">{{ f.name }}<span v-if="f.required" class="text-destructive" title="It has to be there">*</span></span>
      <span class="w-36 shrink-0 truncate text-muted-foreground" :title="f.type">{{ f.type }}</span>
      <span class="min-w-0 flex-1 text-muted-foreground">{{ f.note }}<span v-if="f.values.length" class="font-mono text-[12px]" :class="f.note && 'ml-1.5'">{{ f.values.slice(0, 12).join(" · ") }}{{ f.values.length > 12 ? "…" : "" }}</span></span>
    </li>
  </ul>
</template>
