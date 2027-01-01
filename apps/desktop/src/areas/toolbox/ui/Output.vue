<script setup lang="ts">
import CopyButton from "./CopyButton.vue";

/** What a tool gives back: a text to select, or to copy whole. In `Panes` it
 *  takes the height of its side, also while it is empty or refused. `bare` is
 *  only the text, for who has its name and its button already. */
withDefaults(defineProps<{ value: string; label?: string; problem?: string | null; placeholder?: string; wrap?: boolean; tall?: boolean; fill?: boolean; bare?: boolean }>(), { label: "Result", wrap: true });
</script>

<template>
  <div :class="fill ? 'flex min-h-0 min-w-0 flex-col' : 'min-w-0'">
    <div v-if="!bare" class="mb-1.5 flex h-6 items-center gap-2">
      <p class="min-w-0 flex-1 truncate text-[13px] font-medium">{{ label }}</p>
      <slot name="actions" />
      <CopyButton v-if="value && !problem" :value="value" />
    </div>
    <div v-if="problem" class="border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] leading-relaxed text-destructive" :class="fill ? 'min-h-24 flex-auto' : ''" role="alert">{{ problem }}</div>
    <p v-else-if="!value" class="border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground" :class="fill ? 'min-h-24 flex-auto' : ''" data-testid="output">{{ placeholder }}</p>
    <pre
      v-else
      class="selectable overflow-auto border bg-card px-3 py-2 font-mono text-[12.5px] leading-relaxed [font-feature-settings:'calt'_0]"
      :class="[wrap ? 'whitespace-pre-wrap break-words' : '', fill ? 'max-h-[60vh] min-h-24 flex-auto lg:max-h-none' : tall ? 'max-h-[60vh] min-h-40' : 'min-h-[38px]']"
      tabindex="0"
      data-testid="output"
      >{{ value }}</pre>
  </div>
</template>
