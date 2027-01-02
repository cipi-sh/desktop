<script setup lang="ts">
import type { Component } from "vue";

/** In place of a blank page: what will be here once there is something to
 *  read, each thing with why one would look at it. */
defineProps<{ title: string; items: readonly { icon: Component; title: string; text: string }[] }>();
</script>

<template>
  <section class="border border-dashed border-input px-5 py-4" data-testid="awaiting">
    <p class="text-[13px] font-medium">{{ title }}</p>
    <ul class="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
      <li v-for="item in items" :key="item.title" class="flex gap-3">
        <component :is="item.icon" class="mt-0.5 size-4 shrink-0 text-faint" aria-hidden="true" />
        <p class="min-w-0 text-[13px] leading-snug"><span class="font-medium">{{ item.title }}</span><span class="mt-0.5 block text-muted-foreground">{{ item.text }}</span></p>
      </li>
    </ul>
  </section>
</template>
