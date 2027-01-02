<script setup lang="ts" generic="T">
import { CARD, SECTION_LABEL } from "@/components/ui/styles";

/** The things that weigh the most, each with a bar as long as it weighs. */
export interface Row<T> {
  key: string;
  label: string;
  /** Beside the label: whose it is. */
  about?: string;
  value: string;
  /** Under the value. */
  more?: string;
  /** Against the first, of 1. */
  share: number;
  bad?: boolean;
  mono?: boolean;
  item: T;
}
defineProps<{ title: string; hint?: string; rows: readonly Row<T>[]; none: string; opens?: boolean }>();
defineEmits<{ open: [item: T] }>();
</script>

<template>
  <section class="flex min-w-0 flex-col" :class="CARD">
    <header class="flex items-baseline gap-3 px-4 pb-2 pt-3.5"><h3 :class="SECTION_LABEL">{{ title }}</h3><span v-if="hint" class="min-w-0 flex-1 truncate text-right text-[12px] text-muted-foreground">{{ hint }}</span><slot name="end" /></header>
    <p v-if="!rows.length" class="px-4 pb-4 pt-1 text-[13px] leading-relaxed text-muted-foreground">{{ none }}</p>
    <ul v-else class="pb-2">
      <li v-for="r in rows" :key="r.key">
        <component :is="opens ? 'button' : 'div'" :type="opens ? 'button' : undefined" class="relative flex w-full items-center gap-3 px-4 py-1.5 text-left" :class="opens && 'hover:bg-accent/50'" @click="opens && $emit('open', r.item)">
          <span class="min-w-0 flex-1">
            <span class="flex items-baseline gap-2"><span class="min-w-0 truncate text-[13px]" :class="r.mono !== false && 'font-mono text-[12.5px]'" :title="r.label">{{ r.label }}</span><span v-if="r.about" class="shrink-0 text-[12px] text-muted-foreground">{{ r.about }}</span></span>
            <span class="mt-1 block h-[3px] w-full bg-muted"><span class="block h-full" :class="r.bad ? 'bg-destructive/70' : 'bg-brand/60'" :style="{ width: `${Math.max(1, Math.min(100, r.share * 100))}%` }" /></span>
          </span>
          <span class="w-24 shrink-0 text-right"><span class="block text-[13px] tabular-nums" :class="r.bad && 'text-destructive'">{{ r.value }}</span><span v-if="r.more" class="block text-[11.5px] text-muted-foreground">{{ r.more }}</span></span>
        </component>
      </li>
    </ul>
  </section>
</template>
