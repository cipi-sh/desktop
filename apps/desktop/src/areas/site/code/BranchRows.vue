<script setup lang="ts">
import type { Branch, Spot } from "./engineApi";
import KindIcon from "./KindIcon.vue";

/** The classes above or below another, one inside of the other. */
withDefaults(defineProps<{ all: Branch[]; depth?: number }>(), { depth: 0 });
const emit = defineEmits<{ go: [Spot] }>();
const TIES = { extends: "extends", implements: "implements", uses: "uses", mixin: "asks" } as const;
</script>

<template>
  <template v-for="(branch, i) in all" :key="`${branch.inside}-${branch.name}-${i}`">
    <button
      type="button"
      class="flex h-7 w-full items-center gap-1.5 pr-3 text-left text-[13px] enabled:hover:bg-accent/60 disabled:text-muted-foreground"
      :style="{ paddingLeft: `${12 + depth * 14}px` }"
      :disabled="!branch.spot"
      :title="branch.spot ? `${branch.spot.path}:${branch.spot.line}` : 'Not installed here'"
      @click="branch.spot && emit('go', branch.spot)"
    >
      <KindIcon :kind="branch.spot?.kind ?? 'class'" /><span class="shrink-0">{{ branch.name }}</span><span class="min-w-0 flex-1 truncate text-xs text-faint">{{ branch.inside }}</span><span v-if="branch.tie" class="shrink-0 text-[11px] text-faint">{{ TIES[branch.tie] }}</span>
    </button>
    <BranchRows v-if="branch.more.length" :all="branch.more" :depth="depth + 1" @go="emit('go', $event)" />
  </template>
</template>
