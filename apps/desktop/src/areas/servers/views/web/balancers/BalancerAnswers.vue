<script setup lang="ts">
import DataTable from "../../../ui/DataTable.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import { useServerData } from "../../../useServer";

interface Stats {
  requests: number;
  retried: number;
  backends?: { address: string; requests: number; share: number; s5xx: number; avg_ms: number }[];
}

/** What each server answered, from the last lines of the balancer's log. */
const props = defineProps<{ base: string; cache: string }>();
const stats = useServerData(`${props.cache}/stats`, (api) => api.get<Stats>(`${props.base}/stats`, { query: { lines: 20000 } }));
const whole = (n: number): string => n.toLocaleString("en-US");
</script>

<template>
  <Section title="What each server answered" :description="stats.data.value ? `The last ${whole(stats.data.value.requests)} requests. ${whole(stats.data.value.retried)} were tried on a second server.` : undefined" flush>
    <Remote v-slot="{ data }" :from="stats" what="The answers" height="160px" bare>
      <DataTable
        label="Answers of each server"
        :rows="data.backends ?? []"
        :row-key="(r) => r.address"
        empty="No request yet."
        :columns="[
          { key: 'address', label: 'Server', mono: true },
          { key: 'share', label: 'Share', class: 'w-[34%]' },
          { key: 'requests', label: 'Requests', align: 'right', mono: true },
          { key: 's5xx', label: '5xx', align: 'right', mono: true },
          { key: 'avg', label: 'Average', align: 'right', mono: true },
        ]"
      >
        <template #share="{ row }">
          <span class="flex items-center gap-3"><span class="h-1.5 flex-1 bg-muted" aria-hidden="true"><span class="block h-full bg-brand" :style="{ width: `${row.share}%` }" /></span><span class="w-10 text-right font-mono text-[12.5px]">{{ row.share }}%</span></span>
        </template>
        <template #requests="{ row }">{{ whole(row.requests) }}</template>
        <template #s5xx="{ row }"><span :class="row.s5xx ? 'text-destructive' : ''">{{ whole(row.s5xx) }}</span></template>
        <template #avg="{ row }">{{ row.avg_ms }} ms</template>
      </DataTable>
    </Remote>
  </Section>
</template>
