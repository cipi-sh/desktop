<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import InfoBanner from "@/components/ui/InfoBanner.vue";

import { count } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useServer, useServerData } from "../../useServer";

interface Site {
  app: string;
  domain?: string | null;
  version?: string | null;
  managed?: string;
  core_update?: { version: string; type?: string } | null;
  updates?: number;
  snapshots?: number;
}

const { id } = useServer();
const wordpress = useServerData("wordpress", (api) => api.get<{ wp_cli?: boolean; apps?: Site[] }>("/wordpress"));
const sites = computed(() => [...(wordpress.data.value?.apps ?? [])].sort((a, b) => (b.updates ?? 0) - (a.updates ?? 0)));
const waiting = computed(() => sites.value.reduce((n, s) => n + (s.updates ?? 0), 0));
</script>

<template>
  <ServerPage title="WordPress" :refreshing="wordpress.refreshing.value" @refresh="wordpress.refresh()">
    <Remote v-slot="{ data }" :from="wordpress" what="WordPress" height="240px">
      <InfoBanner v-if="data.wp_cli === false" variant="warning">
        WP-CLI, which reads and updates WordPress, is not on this server. <RouterLink :to="`/servers/${id}/services?tab=packages`" class="text-brand underline-offset-4 hover:underline">Install wp-cli</RouterLink>
      </InfoBanner>
      <Section
        title="Sites"
        :description="`${waiting ? `${count(waiting, 'update')} waiting. ` : ''}Each is updated on its own page, with a snapshot first. A site whose code comes from a repository is updated by its deploy.`"
        :count="sites.length"
        flush
      >
        <DataTable
          label="WordPress sites"
          :rows="sites"
          :row-key="(s) => s.app"
          empty="No app of this server runs WordPress."
          :columns="[
            { key: 'app', label: 'App' },
            { key: 'domain', label: 'Domain', mono: true, from: 'md' },
            { key: 'version', label: 'WordPress' },
            { key: 'updates', label: 'Updates' },
            { key: 'managed', label: 'Updated by', from: 'lg' },
          ]"
        >
          <template #app="{ row }"><AppLink :app="row.app" section="wordpress" /></template>
          <template #version="{ row }"><span class="font-mono text-[12.5px]">{{ row.version ?? "-" }}</span><span v-if="row.core_update" class="ml-2 text-xs text-warning">{{ row.core_update.version }} is out</span></template>
          <template #updates="{ row }"><Status :tone="row.updates ? 'warn' : 'ok'">{{ row.updates ? `${row.updates} waiting` : "Up to date" }}</Status></template>
          <template #managed="{ row }"><span class="text-muted-foreground">{{ row.managed === "git" ? "Its deploy" : `Cipi, ${count(row.snapshots ?? 0, "snapshot")} kept` }}</span></template>
        </DataTable>
      </Section>
    </Remote>
  </ServerPage>
</template>
