<script setup lang="ts" generic="Row extends object">
import { cn } from "@/lib/utils";

import { FROM, type Column } from "./table";

/** Rows on a card, from edge to edge: put it in a `Section` with `flush`. */
defineProps<{
  rows: readonly Row[];
  columns: readonly Column[];
  rowKey: (row: Row) => string | number;
  /** What it lists, for a screen reader. */
  label: string;
  empty?: string;
  /** A row that does not count at the moment: suspended, off. */
  dim?: (row: Row) => boolean;
}>();

const raw = (row: Row, key: string): string => {
  const value = (row as Record<string, unknown>)[key];
  return value === null || value === undefined || value === "" ? "-" : String(value);
};
</script>

<template>
  <div class="overflow-x-auto">
    <table class="w-full border-collapse text-left text-[13px]" :aria-label="label">
      <thead>
        <tr class="border-b">
          <th
            v-for="c in columns"
            :key="c.key"
            scope="col"
            :class="cn('whitespace-nowrap px-4 py-2 text-xs font-medium text-muted-foreground first:pl-5 last:pr-5', c.align === 'right' && 'text-right', c.from && FROM[c.from], c.class)"
          >
            <span v-if="c.label">{{ c.label }}</span>
            <span v-else class="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="rowKey(row)" class="group border-b last:border-b-0 hover:bg-muted/50" :class="dim?.(row) ? 'text-muted-foreground' : ''">
          <td
            v-for="c in columns"
            :key="c.key"
            :class="cn('h-11 px-4 py-1.5 align-middle first:pl-5 last:pr-5', c.align === 'right' && 'text-right', c.mono && 'font-mono text-[12.5px]', c.from && FROM[c.from], c.class)"
          >
            <slot :name="c.key" :row="row as Row">{{ raw(row as Row, c.key) }}</slot>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="columns.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">
            <slot name="empty">{{ empty ?? "Nothing here yet." }}</slot>
          </td>
        </tr>
        <slot name="after" />
      </tbody>
    </table>
  </div>
</template>
