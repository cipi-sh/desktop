<script setup lang="ts">
import { computed } from "vue";

import CopyText from "./CopyText.vue";

/** A label and its value, as text, as something to copy, or as a slot. */
const props = defineProps<{ label: string; value?: string | number | null; mono?: boolean; copy?: boolean; hint?: string }>();
const said = computed(() => (props.value === null || props.value === undefined || props.value === "" ? null : String(props.value)));
</script>

<template>
  <div class="flex min-h-9 items-center gap-4 border-b py-1.5 last:border-b-0">
    <dt class="w-40 shrink-0 text-[13px] text-muted-foreground">
      {{ label }}
      <span v-if="hint" class="block text-[11px] leading-snug text-faint">{{ hint }}</span>
    </dt>
    <dd class="min-w-0 flex-1 text-[13px]">
      <slot>
        <CopyText v-if="copy && said" :value="said" :label="label.toLowerCase()" />
        <span v-else-if="said" class="selectable break-words" :class="mono ? 'font-mono text-[12.5px]' : ''">{{ said }}</span>
        <span v-else class="text-faint">Not set</span>
      </slot>
    </dd>
    <div v-if="$slots.action" class="flex shrink-0 items-center gap-2"><slot name="action" /></div>
  </div>
</template>
