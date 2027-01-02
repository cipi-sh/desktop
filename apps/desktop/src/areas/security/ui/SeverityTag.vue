<script setup lang="ts">
import type { Severity } from "../backend";
import { SEVERITY_NAMES } from "../lib/summary";

/** How bad, in a word and a square: never by the colour alone. */
defineProps<{ severity: Severity; count?: number }>();
const SQUARE: Record<Severity, string> = { critical: "bg-destructive", high: "bg-[#E8590C] dark:bg-[#FF922B]", medium: "bg-[#F2B705]", low: "bg-faint" };
</script>

<template>
  <span class="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium" :class="severity === 'critical' ? 'text-destructive' : 'text-muted-foreground'"><span class="size-2 shrink-0" :class="SQUARE[severity]" aria-hidden="true" /><template v-if="count !== undefined"><span class="font-mono">{{ count }}</span><span class="sr-only">{{ SEVERITY_NAMES[severity] }}</span></template><template v-else>{{ SEVERITY_NAMES[severity] }}</template></span>
</template>
