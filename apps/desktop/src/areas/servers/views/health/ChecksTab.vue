<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import { ago, date } from "../../lib/format";
import { readChecks, readHealth } from "../../lib/status";
import AppLink from "../../ui/AppLink.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useServer, useServerData } from "../../useServer";

/** What the server watches by itself, and the health checks of the apps. */
const { id } = useServer();
const monitor = useServerData("monitor", async (api) => readChecks(await api.get("/monitor")));
const health = useServerData("health", async (api) => readHealth(await api.get("/health")));
const reminder = computed(() => {
  const minutes = monitor.data.value?.reminder;
  return minutes ? (minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`) : null;
});
</script>

<template>
  <Section title="The server" description="Checked every few minutes. A check that changes state notifies you once, and again while it lasts." flush>
    <template #actions><RouterLink :to="`/servers/${id}/notifications`" class="text-[13px] text-brand underline-offset-4 hover:underline">Who is notified</RouterLink></template>
    <Remote v-slot="{ data }" :from="monitor" what="Checks" height="240px" bare>
      <DataTable
        label="Checks of the server"
        :rows="data.checks"
        :row-key="(c) => c.name"
        :dim="(c) => !c.enabled"
        empty="The server listed no check."
        :columns="[
          { key: 'label', label: 'Check' },
          { key: 'state', label: 'State' },
          { key: 'thresholds', label: 'Limits', from: 'md' },
          { key: 'last', label: 'Last alert', align: 'right' },
        ]"
      >
        <template #label="{ row }"><span class="font-medium">{{ row.label }}</span></template>
        <template #state="{ row }"><Status :tone="row.tone">{{ row.word }}</Status></template>
        <template #thresholds="{ row }"><span class="text-muted-foreground">{{ row.thresholds }}</span></template>
        <template #last="{ row }"><span class="text-muted-foreground">{{ date(row.lastAlert) ? ago(row.lastAlert) : "Never" }}</span></template>
      </DataTable>
    </Remote>
    <template #note>
      <span class="flex flex-wrap items-center gap-x-1.5"><template v-if="reminder">What stays wrong is said again every {{ reminder }}.</template> Limits are changed on the server: <CopyText value="sudo cipi monitor" label="command" /></span>
    </template>
  </Section>
  <Section title="Health of the apps" description="Whether each app answers as it should. Added and changed on the app's page." flush>
    <Remote v-slot="{ data }" :from="health" what="Health checks" height="160px" bare>
      <DataTable
        label="Health checks of the apps"
        :rows="data"
        :row-key="(h) => h.app"
        empty="No app has a health check yet. Add one on the app's page to be told when it stops answering."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'state', label: 'State' },
          { key: 'url', label: 'Asks', from: 'md' },
          { key: 'expect', label: 'Expects', align: 'right', mono: true },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" section="health" /></template>
        <template #state="{ row }"><Status :tone="row.tone">{{ row.word }}{{ row.failures > 1 && row.tone === "bad" ? `, ${row.failures} times in a row` : "" }}</Status></template>
        <template #url="{ row }"><CopyText :value="row.url" label="URL" /></template>
        <template #expect="{ row }">HTTP {{ row.expect }}</template>
      </DataTable>
    </Remote>
  </Section>
</template>
