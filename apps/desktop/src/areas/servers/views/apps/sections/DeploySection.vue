<script setup lang="ts">
import { computed } from "vue";

import LogViewer from "../../../ui/LogViewer.vue";
import Section from "../../../ui/Section.vue";
import { useServer, useServerData } from "../../../useServer";
import { hasReleases } from "../app";
import { useDeploy } from "../deploy/data";
import HistoryCard from "../deploy/HistoryCard.vue";
import type { DeployKey } from "../deploy/key";
import KeyCard from "../deploy/KeyCard.vue";
import { currentPart } from "../deploy/log";
import StepsCard from "../deploy/StepsCard.vue";
import WebhookCard from "../deploy/WebhookCard.vue";
import { useApp } from "../useApp";

/** Its deploys: the one that runs, those that ran, what starts one and what
 *  one does. Starting one is the button of the page. */
const { api } = useServer();
const { app, name, path, data } = useApp();
const { banner } = useDeploy(name);
const live = computed(() => (banner.value && banner.value.state !== "queued" ? banner.value : null));
const key = useServerData<DeployKey>(data("deploy-key"), (api) => api.get(path("deploy-key")), { immediate: !!app.value.repository });

async function read(): Promise<string[]> {
  const found = await api.get<{ files?: { lines?: string[] }[] }>(path("logs"), { query: { type: "deploy", per_page: 500 } });
  return currentPart(found.files?.[0]?.lines ?? []);
}
</script>

<template>
  <Section v-if="live" :title="live.state === 'running' ? 'Running now' : 'Where it stopped'">
    <LogViewer :source="`deploy/${live.startedAt ?? live.state}`" :read="read" title="deploy.log" height="22rem" :every-ms="3000" :auto-follow="live.state === 'running'" :file="`${name}-deploy.log`" />
  </Section>
  <HistoryCard :verbose="key.data.value !== null" />
  <template v-if="app.repository">
    <WebhookCard />
    <KeyCard :from="key" />
  </template>
  <StepsCard v-if="hasReleases(app)" />
</template>
