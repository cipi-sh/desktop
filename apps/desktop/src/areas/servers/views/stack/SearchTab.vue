<script setup lang="ts">
import { computed } from "vue";

import AppLink from "../../ui/AppLink.vue";
import CopyText from "../../ui/CopyText.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useServerData } from "../../useServer";

interface Search {
  installed: boolean;
  running?: boolean;
  version?: string;
  health?: string;
  data_size?: string;
  host?: string;
  port?: number;
  apps?: Record<string, { prefix?: string } | null>;
}

const search = useServerData("search", (api) => api.get<Search>("/search"));
const apps = computed(() => Object.entries(search.data.value?.apps ?? {}));
</script>

<template>
  <Remote v-slot="{ data }" :from="search" what="Search" height="240px">
    <Section title="Meilisearch" description="The search engine the Laravel apps of this server can share, each under a prefix of its own. Turn it on for an app on the app's page.">
      <Details v-if="data.installed">
        <DetailRow label="State"><Status :tone="data.running ? 'ok' : 'bad'">{{ data.running ? "Running" : "Stopped" }}</Status></DetailRow>
        <DetailRow label="Version" :value="data.version" mono />
        <DetailRow label="Says it is" :value="data.health" />
        <DetailRow label="Data" :value="data.data_size" mono />
        <DetailRow label="Address" :value="`${data.host ?? '127.0.0.1'}:${data.port ?? 7700}`" copy />
        <DetailRow label="Used by">
          <ul v-if="apps.length" class="py-1">
            <li v-for="[app, use] in apps" :key="app"><AppLink :app="app" /> <span v-if="use?.prefix" class="text-xs text-muted-foreground">with the prefix <span class="font-mono">{{ use.prefix }}</span></span></li>
          </ul>
          <span v-else class="text-faint">No app yet</span>
        </DetailRow>
      </Details>
      <Status v-else tone="idle">Not installed</Status>
      <template #note>
        <span class="flex flex-wrap items-center gap-x-1.5">
          {{ data.installed ? "Updating it and changing its key are done on the server:" : "Install it on the server, then turn it on for an app:" }}
          <CopyText :value="data.installed ? 'sudo cipi search' : 'sudo cipi search install'" label="command" />
        </span>
      </template>
    </Section>
  </Remote>
</template>
