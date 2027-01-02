<script setup lang="ts">
import type { InsightsSiteRow } from "@/ipc/types";
import { formatCount, formatMs } from "@/lib/insights";
import { CARD } from "@/components/ui/styles";

import Spark from "./Spark.vue";

/** What each site answered: how much, how fast, how often badly. */
defineProps<{ rows: readonly InsightsSiteRow[]; hostOf: (site: string) => string }>();
defineEmits<{ open: [site: string] }>();
const failed = (r: InsightsSiteRow): string => (r.kpis.failed_pct > 0 ? `${r.kpis.failed_pct.toFixed(r.kpis.failed_pct < 10 ? 1 : 0)}%` : "0");
</script>

<template>
  <div class="overflow-x-auto" :class="CARD">
    <table class="w-full text-[13px]">
      <thead class="text-left text-[12px] text-muted-foreground"><tr class="border-b"><th class="px-4 py-2 font-medium">Site</th><th class="w-44 px-3 py-2 font-medium">Requests over time</th><th class="px-3 py-2 text-right font-medium">Requests</th><th class="px-3 py-2 text-right font-medium" title="Half of the requests are faster than this">Usual time</th><th class="px-3 py-2 text-right font-medium" title="One in twenty is slower than this">Slow ones</th><th class="px-3 py-2 text-right font-medium">Failed</th><th class="px-4 py-2 text-right font-medium">Issues</th></tr></thead>
      <tbody class="divide-y">
        <tr v-for="r in rows" :key="r.site" class="cursor-pointer hover:bg-accent/50" :data-testid="`row-${r.site}`" @click="$emit('open', r.site)">
          <td class="max-w-64 px-4 py-2"><button type="button" class="max-w-full truncate text-left font-medium hover:underline">{{ hostOf(r.site) }}</button></td>
          <td class="px-3 py-2"><Spark :points="r.series.map((p) => ({ at: p.t_ms, value: p.count }))" :height="24" :say="(n) => `${formatCount(n)} requests`" :label="`Requests of ${r.site} over time`" /></td>
          <td class="px-3 py-2 text-right tabular-nums">{{ formatCount(r.kpis.requests) }}</td>
          <td class="px-3 py-2 text-right tabular-nums">{{ formatMs(r.kpis.p50_ms) }}</td>
          <td class="px-3 py-2 text-right tabular-nums" :class="(r.kpis.p95_ms ?? 0) >= 1000 && 'text-warning'">{{ formatMs(r.kpis.p95_ms) }}</td>
          <td class="px-3 py-2 text-right tabular-nums" :class="r.kpis.failed_pct > 0 && 'text-destructive'">{{ failed(r) }}</td>
          <td class="px-4 py-2 text-right tabular-nums" :class="r.open_issues ? 'text-warning' : 'text-faint'">{{ r.open_issues }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
