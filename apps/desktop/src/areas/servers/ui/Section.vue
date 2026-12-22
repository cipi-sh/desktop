<script setup lang="ts">
/**
 * One subject of a page: what it is, what can be done about all of it, and the
 * thing itself on a card. `flush` lets a list or a table touch the card's edge.
 */
defineProps<{ title?: string; description?: string; flush?: boolean; count?: number }>();
</script>

<template>
  <section>
    <header v-if="title || $slots.actions" class="mb-3 flex items-end gap-4">
      <div class="min-w-0 flex-1">
        <h3 class="flex items-baseline gap-2 font-display text-[15px] font-semibold leading-snug">
          {{ title }}
          <span v-if="count !== undefined" class="font-mono text-xs font-normal text-faint">{{ count }}</span>
        </h3>
        <p v-if="description || $slots.description" class="mt-0.5 max-w-[68ch] text-[13px] leading-relaxed text-muted-foreground">
          <slot name="description">{{ description }}</slot>
        </p>
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 items-center gap-2"><slot name="actions" /></div>
    </header>
    <div class="border bg-card" :class="flush ? '' : 'p-5'"><slot /></div>
    <p v-if="$slots.note" class="mt-2 text-xs leading-relaxed text-muted-foreground"><slot name="note" /></p>
  </section>
</template>
