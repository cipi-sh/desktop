<script setup lang="ts">
import type { Component } from "vue";

/** A part of an app that is not on yet: what it does, what it needs, and the one button that turns it on. */
defineProps<{ icon: Component; title: string; points?: readonly string[] }>();
</script>

<template>
  <section class="border bg-card px-6 py-8">
    <component :is="icon" class="size-6 text-brand" aria-hidden="true" />
    <h3 class="mt-4 font-display text-lg font-semibold">{{ title }}</h3>
    <div class="mt-1.5 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground"><slot /></div>
    <ul v-if="points?.length" class="mt-3 max-w-[62ch] space-y-1 text-[13px] leading-relaxed">
      <li v-for="point in points" :key="point" class="flex gap-2.5"><span class="mt-[7px] size-1.5 shrink-0 bg-brand" aria-hidden="true" />{{ point }}</li>
    </ul>
    <div v-if="$slots.form" class="mt-5 max-w-[640px]"><slot name="form" /></div>
    <div class="mt-5 flex flex-wrap items-center gap-2"><slot name="action" /></div>
  </section>
</template>
