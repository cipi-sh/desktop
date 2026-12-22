<script setup lang="ts">
import { computed, useId } from "vue";

/**
 * A field of a form: its label, what it wants, and why it was refused. The
 * slot gets the `id` for the control and `invalid` to mark it.
 */
const props = defineProps<{ label: string; hint?: string; error?: string | null; optional?: boolean }>();
const id = useId();
const describedBy = computed(() => (props.error || props.hint ? `${id}-note` : undefined));
</script>

<template>
  <div>
    <div class="mb-1.5 flex items-baseline gap-2">
      <label :for="id" class="text-[13px] font-medium">{{ label }}</label>
      <span v-if="optional" class="text-xs text-faint">Optional</span>
      <span v-if="$slots.aside" class="ml-auto text-xs"><slot name="aside" /></span>
    </div>
    <slot :id="id" :invalid="!!error" :described-by="describedBy" />
    <p v-if="error" :id="`${id}-note`" class="mt-1.5 text-xs leading-relaxed text-destructive" role="alert">{{ error }}</p>
    <p v-else-if="hint || $slots.hint" :id="`${id}-note`" class="mt-1.5 text-xs leading-relaxed text-muted-foreground">
      <slot name="hint">{{ hint }}</slot>
    </p>
  </div>
</template>
