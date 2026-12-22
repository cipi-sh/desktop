<script setup lang="ts">
import { cn } from "@/lib/utils";

import type { ItemKind } from "../api";
import { KINDS } from "../kinds";

/** The square with the icon of an item's kind. */
withDefaults(defineProps<{ kind: ItemKind; active?: boolean; size?: "sm" | "md" | "lg" }>(), { size: "md" });
</script>

<template>
  <span
    :class="
      cn(
        'grid shrink-0 place-items-center border',
        size === 'sm' && 'size-7',
        size === 'md' && 'size-8',
        size === 'lg' && 'size-11',
        active ? 'border-brand/30 bg-card text-brand' : 'bg-card text-muted-foreground',
      )
    "
    aria-hidden="true"
  >
    <component :is="KINDS[kind].icon" :class="size === 'lg' ? 'size-5' : size === 'sm' ? 'size-3.5' : 'size-4'" />
  </span>
</template>
