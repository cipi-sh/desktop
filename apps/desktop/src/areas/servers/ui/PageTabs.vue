<script setup lang="ts" generic="T extends string">
/** The parts of a page, in a row under its title. The address keeps the open one: see `useTab`. */
defineProps<{ modelValue: T; tabs: readonly { value: T; label: string; count?: number; alert?: boolean }[]; label: string }>();
const emit = defineEmits<{ "update:modelValue": [T] }>();

function step(event: KeyboardEvent, by: number): void {
  const all = [...((event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>("[role=tab]") ?? [])];
  const next = all[(all.indexOf(event.currentTarget as HTMLElement) + by + all.length) % all.length];
  next?.focus();
  next?.click();
}
</script>

<template>
  <div role="tablist" :aria-label="label" class="scrollbar-slim flex shrink-0 gap-1 overflow-x-auto border-b px-5">
    <button
      v-for="tab in tabs"
      :key="tab.value"
      type="button"
      role="tab"
      :aria-selected="tab.value === modelValue"
      :tabindex="tab.value === modelValue ? 0 : -1"
      class="-mb-px flex h-10 items-center gap-2 whitespace-nowrap border-b-2 px-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      :class="tab.value === modelValue ? 'border-brand font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'"
      @click="emit('update:modelValue', tab.value)"
      @keydown.right.prevent="step($event, 1)"
      @keydown.left.prevent="step($event, -1)"
    >
      {{ tab.label }}
      <span v-if="tab.count !== undefined" class="font-mono text-[11px]" :class="tab.alert ? 'text-destructive' : 'text-faint'">{{ tab.count }}</span>
    </button>
  </div>
</template>
