<script setup lang="ts">
import { Eye, EyeOff } from "lucide-vue-next";
import { onUnmounted, ref } from "vue";

import CopyText from "./CopyText.vue";

/**
 * A labelled value to take away. A masked one shows dots until asked for, and
 * hides again when it leaves the page; copying it does not need to show it.
 */
defineProps<{ label: string; value: string; masked?: boolean }>();

const shown = ref(false);
onUnmounted(() => (shown.value = false));
</script>

<template>
  <div class="flex items-center gap-3 border-b px-3.5 py-2.5 last:border-b-0">
    <div class="min-w-0 flex-1">
      <p class="text-[11px] font-medium text-muted-foreground">{{ label }}</p>
      <CopyText :value="value" :label="label.toLowerCase()" class="mt-0.5 w-full">
        <template v-if="masked && !shown">••••••••••••</template>
        <span v-else :class="shown ? 'whitespace-pre-wrap break-all' : ''">{{ value }}</span>
      </CopyText>
    </div>
    <button
      v-if="masked"
      type="button"
      class="grid size-8 shrink-0 place-items-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      :aria-label="`${shown ? 'Hide' : 'Show'} ${label}`"
      :aria-pressed="shown"
      @click="shown = !shown"
    >
      <component :is="shown ? EyeOff : Eye" class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>
