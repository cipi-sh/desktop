<script setup lang="ts">
import { computed, ref } from "vue";

import type { Tool } from "./api";

/** The tools of a server: the ones that only read are marked. */
const props = defineProps<{ tools: readonly Tool[] }>();

const FEW = 14;
const all = ref(false);
const shown = computed(() => (all.value ? props.tools : props.tools.slice(0, FEW)));
</script>

<template>
  <div>
    <ul class="flex flex-wrap gap-1.5" aria-label="Its tools">
      <li v-for="t in shown" :key="t.name" class="inline-flex h-6 items-center gap-1.5 border bg-background px-2 font-mono text-[11.5px]" :title="t.about || t.name">
        {{ t.name }}<span v-if="t.looks" class="font-sans text-[11px] text-success">reads</span>
      </li>
      <li v-if="tools.length > FEW && !all"><button type="button" class="h-6 px-2 text-xs text-brand hover:underline" @click="all = true">{{ tools.length - FEW }} more</button></li>
    </ul>
  </div>
</template>
