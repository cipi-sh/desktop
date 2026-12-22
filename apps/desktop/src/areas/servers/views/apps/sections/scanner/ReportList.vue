<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";

import { fullDate, moment } from "../../../../lib/format";
import DataTable from "../../../../ui/DataTable.vue";
import Remote from "../../../../ui/Remote.vue";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { useServerData } from "../../../../useServer";
import { useApp } from "../../useApp";
import { SEVERITIES, sentence, severityTone, type ReportLine } from "./read";
import ReportView from "./ReportView.vue";

/** One report for each scan; the open one takes the place of the list. */
const { path, data } = useApp();
const route = useRoute();
const router = useRouter();
const from = useServerData<ReportLine[]>(data("secscan/reports"), async (api) => (await api.get<ReportLine[] | null>(path("secscan", "reports"))) ?? []);
const show = (id: string | undefined): void => void router.replace({ query: { ...route.query, report: id } });
const COLUMNS = [
  { key: "finished_at", label: "When", class: "whitespace-nowrap" },
  { key: "score", label: "Score", class: "whitespace-nowrap" },
  { key: "open", label: "Found" },
  { key: "profile", label: "Depth", from: "lg" as const },
  { key: "trigger", label: "Started", from: "lg" as const, class: "whitespace-nowrap" },
  { key: "do", label: "", align: "right" as const },
];
</script>

<template>
  <ReportView v-if="typeof route.query.report === 'string'" :id="route.query.report" @back="show(undefined)" />
  <Section v-else title="Reports" description="One for each scan, with every check and its result." flush>
    <Remote v-slot="{ data: reports }" :from="from" what="The reports" height="200px" bare>
      <DataTable :rows="reports" :columns="COLUMNS" :row-key="(r) => r.id" label="Reports" empty="No scan yet.">
        <template #finished_at="{ row }"><span :title="fullDate(row.finished_at)">{{ moment(row.finished_at) }}</span></template>
        <template #score="{ row }"><span class="font-display font-semibold">{{ row.grade }}</span> <span class="tnum text-muted-foreground">{{ row.score }}/100</span></template>
        <template #open="{ row }">
          <span class="flex flex-wrap gap-x-4 gap-y-1">
            <Status v-for="s in SEVERITIES.filter((s) => row.summary?.[s])" :key="s" :tone="severityTone(s)">{{ row.summary?.[s] }} {{ s }}</Status>
            <span v-if="!SEVERITIES.some((s) => row.summary?.[s])" class="text-muted-foreground">nothing</span>
          </span>
        </template>
        <template #profile="{ row }">{{ sentence(row.profile) }}</template>
        <template #trigger="{ row }"><span class="text-muted-foreground">{{ row.trigger === "schedule" ? "on schedule" : "by hand" }}</span></template>
        <template #do="{ row }"><Button variant="ghost" size="sm" :aria-label="`Open the report of ${moment(row.finished_at)}`" @click="show(row.id)">Open</Button></template>
      </DataTable>
    </Remote>
  </Section>
</template>
