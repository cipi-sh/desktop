<script setup lang="ts">
import { cn } from "@/lib/utils";

import type { Environment } from "../api";

/**
 * A server or a database in a sidebar: its whole name, its address under it,
 * and a coloured edge for production. What can be done to it at once appears
 * in place of its mark, under the pointer or with the focus.
 */
defineProps<{
  name: string;
  detail: string;
  environment?: Environment;
  active?: boolean;
  /** It is connected now. */
  live?: boolean;
  title?: string;
}>();
defineEmits<{ select: []; open: [] }>();

const TONES: Partial<Record<Environment, { square: string; word: string }>> = {
  production: { square: "bg-destructive", word: "Production" },
  staging: { square: "bg-warning", word: "Staging" },
  development: { square: "bg-faint/50", word: "Development" },
};
</script>

<template>
  <div
    :class="
      cn(
        'group/row relative flex min-h-[46px] items-center gap-2.5 border-l-[3px] pl-3 pr-2',
        active ? 'border-live bg-selected' : 'border-transparent hover:bg-secondary',
      )
    "
  >
    <slot name="mark" />
    <button
      type="button"
      data-nav-row
      :aria-current="active ? 'page' : undefined"
      :title="title ?? `${name}\n${detail}`"
      class="min-w-0 flex-1 py-1.5 text-left after:absolute after:inset-0 after:content-['']"
      @click="$emit('select')"
      @dblclick="$emit('open')"
      @keydown.enter.prevent="$emit('open')"
    >
      <span class="flex items-center gap-1.5">
        <span :class="cn('truncate text-[13.5px] leading-tight', active ? 'font-semibold' : 'font-medium')">{{ name }}</span>
        <span v-if="live" class="size-2 shrink-0 bg-live" title="Connected"><span class="sr-only">Connected</span></span>
      </span>
      <span class="mt-0.5 block truncate font-mono text-[11.5px] leading-tight text-muted-foreground">{{ detail }}</span>
    </button>
    <span
      v-if="environment && TONES[environment]"
      :class="cn('mr-1.5 size-2 shrink-0 group-focus-within/row:hidden group-hover/row:hidden', TONES[environment]?.square)"
      :title="TONES[environment]?.word"
      ><span class="sr-only">{{ TONES[environment]?.word }}</span></span
    >
    <span class="relative z-[1] hidden shrink-0 items-center group-focus-within/row:flex group-hover/row:flex"><slot name="actions" /></span>
  </div>
</template>
