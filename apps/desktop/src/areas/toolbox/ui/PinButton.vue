<script setup lang="ts">
import { Star } from "lucide-vue-next";
import { computed } from "vue";

import { isPinned, togglePin } from "../lib/shelf";
import type { Tool } from "../tools";

/** Keeps a tool at hand: first on the home page, and on top of the sidebar. */
const props = defineProps<{ tool: Tool; label?: boolean }>();
const pinned = computed(() => isPinned(props.tool.id));
const says = computed(() => (pinned.value ? `Unpin ${props.tool.title}` : `Pin ${props.tool.title}`));
</script>

<template>
  <button
    type="button"
    class="flex h-8 items-center justify-center gap-1.5 text-[13px] transition-colors hover:text-foreground"
    :class="[label ? 'px-2.5 hover:bg-accent' : 'w-8', pinned ? 'text-brand' : 'text-muted-foreground']"
    :aria-label="says"
    :title="pinned ? says : `${says}: it stays on top of the sidebar`"
    :data-testid="`pin-${tool.id}`"
    @click="togglePin(tool.id)"
  >
    <Star class="size-4 shrink-0" :class="pinned ? 'fill-current' : ''" aria-hidden="true" />
    <span v-if="label">{{ pinned ? "Pinned" : "Pin" }}</span>
  </button>
</template>
