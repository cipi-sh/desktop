<script setup lang="ts">
/** A labelled control of a form, with what is wrong with it below. */
defineProps<{ label: string; for?: string; error?: string; hint?: string }>();
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <label class="block text-[13px] font-medium" :for="$props.for">{{ label }}</label>
      <slot name="aside" />
    </div>
    <div class="mt-1.5"><slot /></div>
    <p v-if="error" :id="$props.for && `${$props.for}-error`" role="alert" class="mt-1.5 text-[13px] text-destructive">
      {{ error }}
    </p>
    <p v-else-if="hint" class="mt-1.5 text-xs text-muted-foreground">{{ hint }}</p>
  </div>
</template>
