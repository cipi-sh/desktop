<script setup lang="ts">
import { Cloud, Database, FolderOpen, KeyRound, ListOrdered, Mail, Zap } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { toServerError, type ServerApi } from "../../../api";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import { useServerData } from "../../../useServer";
import { useApp } from "../useApp";
import CacheService from "./aws/CacheService.vue";
import DatabaseService from "./aws/DatabaseService.vue";
import MailService from "./aws/MailService.vue";
import QueueService from "./aws/QueueService.vue";
import { stateOf, TARGETS, type AppAws } from "./aws/read";
import Service from "./aws/Service.vue";
import StorageService from "./aws/StorageService.vue";
import { useAws } from "./aws/useAws";
import Checks, { type CheckLine } from "./parts/Checks.vue";
import ServerLink from "./parts/ServerLink.vue";

/** What the app keeps at AWS instead of on the server, each with settings Cipi writes where the app reads them. */
const { name, app, path, data } = useApp();
const { busy, set } = useAws();
const from = useServerData<AppAws | { missing: string }>(data("aws"), async (api) => {
  try {
    return await api.get<AppAws>(path("aws"), { timeout: 60 });
  } catch (e) {
    const error = toServerError(e);
    if (error.code === "conflict") return { missing: error.message };
    throw error;
  }
});
const aws = computed(() => (from.data.value && !("missing" in from.data.value) ? from.data.value : null));

const open = ref<string | null>(null);
/** What waits for a hand opens by itself, once. */
watch(aws, (now, before) => {
  if (!now || before) return;
  if (now.mail?.attached && !now.mail.verified) open.value = "mail";
  else if (now.database?.pending) open.value = "database";
  else if (now.cache?.pending) open.value = "cache";
}, { immediate: true });
const toggle = (service: string, on: boolean): void => void (open.value = on ? service : null);

const services = computed(() => {
  const now = aws.value;
  if (!now) return [];
  const list = [
    { key: "mail", icon: Mail, title: "Mail", provider: "Amazon SES", state: stateOf(now.mail), summary: now.mail?.domain, problem: now.mail?.attached && !now.mail.verified ? "Domain not verified" : "", part: MailService },
    { key: "storage", icon: FolderOpen, title: "Files", provider: "Amazon S3", state: stateOf(now.storage), summary: now.storage?.bucket, problem: "", part: StorageService },
  ];
  if (!("database" in now)) return list;
  list.push({ key: "database", icon: Database, title: "Database", provider: "Amazon RDS", state: stateOf(now.database), summary: now.database?.instance, problem: "", part: DatabaseService });
  if (now.target === "laravel" || now.target === "symfony") {
    list.push({ key: "cache", icon: Zap, title: "Cache", provider: "ElastiCache", state: stateOf(now.cache), summary: now.cache?.instance, problem: "", part: CacheService });
    list.push({ key: "queues", icon: ListOrdered, title: "Jobs", provider: "Amazon SQS", state: stateOf(now.queues), summary: now.queues?.names?.join(", "), problem: "", part: QueueService });
  }
  return list;
});

const rotate = (): Promise<boolean> =>
  set("keys/rotate", {}, `Give ${name} a new AWS key`, "It has a new key", {
    title: `Give ${name} a new AWS key?`,
    body: "The new key is written where the app reads it, then the old one is deleted. A Laravel app with a cached config picks it up at its next deploy.",
    action: "Make a new key",
    calm: true,
    icon: KeyRound,
  });
const doctor = (api: ServerApi): Promise<{ checks?: CheckLine[] }> => api.get(path("aws", "doctor"), { timeout: 90 });
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from" what="AWS" height="420px">
    <EmptyState v-if="'missing' in read" :icon="Cloud" title="This server does not use AWS yet" :description="read.missing"><ServerLink class="text-[13px]" to="cloud">Set it up on the server's Cloud page</ServerLink></EmptyState>
    <EmptyState v-else-if="!TARGETS[read.target ?? '']" :icon="Cloud" title="Not for this kind of app" description="Cipi can write the AWS settings of Laravel, Symfony and WordPress apps. This one is none of them." />
    <template v-else>
      <Section title="On AWS instead of on the server" flush>
        <template #description>
          For {{ TARGETS[read.target ?? ""] }}, in {{ read.region ?? "the server's region" }}<template v-if="read.key_id">, with key <span class="font-mono">{{ read.key_id }}</span> of <span class="font-mono">{{ read.user }}</span></template>.
        </template>
        <template v-if="read.key_id" #actions><RowMenu name="the AWS key" :busy="busy()" :actions="[{ label: 'Make a new key', icon: KeyRound, run: rotate }]" /></template>
        <Service v-for="service in services" :key="service.key" :icon="service.icon" :title="service.title" :provider="service.provider" :state="service.state" :summary="service.summary" :problem="service.problem" :open="open === service.key" @update:open="toggle(service.key, $event)">
          <component :is="service.part" :aws="read" :suggested="app?.domain ?? ''" />
        </Service>
        <template #note>The app gets a user and a key of its own at AWS. The secret stays on the server.</template>
      </Section>
      <InfoBanner v-if="!('database' in read)" variant="info">The database, the cache and the jobs can go to AWS too, once this server runs a newer Cipi. <ServerLink to="updates">Update it</ServerLink></InfoBanner>
      <Checks title="What its code still needs" description="The packages that read these settings, the domain at SES, and whether the server reaches what is on AWS." :read="doctor" />
    </template>
  </Remote>
</template>
