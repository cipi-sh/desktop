<script setup lang="ts">
import { computed } from "vue";

import { splitPath } from "../lib/words";

/** A path with its file name first in weight: the folder gives way when there is
 *  no room, the name never does. */
const props = defineProps<{ path: string; from?: string | null }>();

const parts = computed(() => splitPath(props.path));
</script>

<template>
  <span
    class="flex min-w-0 items-baseline font-mono text-[12.5px]"
    :title="from ? `${from} → ${path}` : path"
  >
    <span v-if="parts.folder" class="min-w-0 truncate text-muted-foreground">{{ parts.folder }}</span>
    <span class="shrink-0"><span v-if="parts.folder" class="text-muted-foreground">/</span>{{ parts.name }}</span>
    <span v-if="from" class="ml-2 min-w-0 truncate text-[11.5px] text-faint">was {{ splitPath(from).name === parts.name ? from : splitPath(from).name }}</span>
  </span>
</template>
