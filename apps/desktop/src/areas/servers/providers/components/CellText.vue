<script setup lang="ts">
import { ExternalLink } from "lucide-vue-next";

import { openInBrowser } from "@/ipc/client";

import { fullDate } from "../../lib/format";
import Status from "../../ui/Status.vue";
import type { Cell, Column } from "../api";
import { toneOf } from "../lib/look";

/** One value of a list, as its column says. A `plain` badge is only a word. */
defineProps<{ cell: Cell | undefined; column: Column; plain?: boolean }>();
</script>

<template>
  <span v-if="!cell || cell.text === ''" class="text-faint">-</span>
  <span v-else-if="plain && column.format === 'badge'" class="block truncate" :title="cell.text">{{ cell.text }}</span>
  <Status v-else-if="column.format === 'badge' || column.format === 'bool'" :tone="toneOf(column, cell)">{{ cell.text }}</Status>
  <button
    v-else-if="cell.href"
    type="button"
    class="inline-flex max-w-full items-center gap-1.5 underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    :title="cell.href"
    @click="openInBrowser(cell.href)"
  >
    <span class="truncate">{{ cell.text }}</span><ExternalLink class="size-3 shrink-0 text-faint" aria-hidden="true" />
  </button>
  <span v-else-if="column.format === 'date'" class="block truncate text-muted-foreground" :title="fullDate(cell.title)">{{ cell.text }}</span>
  <span v-else class="block truncate" :class="column.format === 'mono' ? 'font-mono text-[12.5px] [font-variant-ligatures:none]' : ''" :title="cell.text">{{ cell.text }}</span>
</template>
