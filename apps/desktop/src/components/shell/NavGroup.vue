<script setup lang="ts">
import NavLink from "@/components/NavLink.vue";

import type { NavItem } from "./types";

/** A labelled group of sidebar links. Without a label it is just the list. */
defineProps<{ label?: string; items: readonly NavItem[] }>();
</script>

<template>
  <div>
    <div v-if="label || $slots.action" class="flex items-center gap-2 px-5 pb-1.5 pt-5">
      <p class="eyebrow min-w-0 flex-1 truncate">{{ label }}</p>
      <slot name="action" />
    </div>
    <ul :class="label ? '' : 'pt-3'">
      <li v-for="item in items" :key="item.to">
        <NavLink v-bind="item" />
      </li>
    </ul>
    <slot />
  </div>
</template>
