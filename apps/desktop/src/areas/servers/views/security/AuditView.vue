<script setup lang="ts">
import { ChevronLeft, ChevronRight, ShieldCheck } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { auditRow, chainStory, type AuditMeta, type AuditRecord, type Chain } from "../../lib/audit";
import { ago, count, fullDate } from "../../lib/format";
import { useAppNames } from "../../useAppNames";
import { useServerData } from "../../useServer";
import { useStored } from "../../useStored";
import AppLink from "../../ui/AppLink.vue";
import Check from "../../ui/Check.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";

/** Who changed what on the server, through the API, MCP or its own shell. */
const PER_PAGE = 50;
const apps = useAppNames();
const days = useStored<"1" | "7" | "30" | "90" | "365">("audit.days", "30");
const source = useStored<"all" | "api" | "server">("audit.source", "all");
const event = ref("");
const app = ref("");
const reads = ref(false);
const page = ref(1);

const trail = useServerData("audit", (api) =>
  api.raw<{ data?: AuditRecord[]; meta?: AuditMeta }>("/audit-log", {
    query: { days: days.value, source: source.value, event: event.value || undefined, app: app.value || undefined, include_audit_reads: reads.value ? 1 : 0, page: page.value, per_page: PER_PAGE },
  }),
);
watch([days, source, event, app, reads], () => {
  if (page.value === 1) void trail.refresh();
  else page.value = 1;
});
watch(page, () => void trail.refresh());

const find = ref("");
const rows = computed(() => (trail.data.value?.data ?? []).map(auditRow));
const shown = computed(() => {
  const words = find.value.trim().toLowerCase();
  return words ? rows.value.filter((r) => `${r.who} ${r.note} ${r.from} ${r.what} ${r.command} ${r.app}`.toLowerCase().includes(words)) : rows.value;
});
const meta = computed(() => trail.data.value?.meta ?? {});
const pages = computed(() => Math.max(1, Math.ceil((meta.value.total ?? 0) / (meta.value.per_page ?? PER_PAGE))));
const serverMissing = computed(() => {
  if (source.value === "api" || !trail.data.value) return null;
  const side = meta.value.sources?.server;
  return side?.available === false ? `Changes made on the server over SSH are not in this list. ${side.reason ?? ""}` : meta.value.sources ? null : "Changes made on the server over SSH are not in this list: the Cipi there is too old.";
});
const filtered = computed(() => event.value !== "" || app.value !== "" || source.value !== "all");

const chain = useServerData("audit/verify", (api) => api.get<Chain>("/audit-log/verify", { timeout: 120 }), { immediate: false });
const verdicts = computed(() => {
  const c = chain.data.value;
  return c ? [chainStory("The API", c), ...(c.server ? [chainStory("The server", c.server)] : [])] : [];
});
const EVENTS = [
  { value: "", label: "Everything" },
  { value: "cli.action", label: "Changes on the server" },
  { value: "api.request", label: "Changes through the API" },
  { value: "api.read", label: "Secrets read" },
  { value: "mcp.call", label: "MCP tools" },
  { value: "auth.denied", label: "Refused" },
];
</script>

<template>
  <ServerPage title="Audit trail" :refreshing="trail.refreshing.value" @refresh="trail.refresh()">
    <Section title="Who changed what" description="Through the API and MCP, with which token and for whom; on the server with sudo cipi, by whom and with which SSH key. The reads of a secret and what was refused, too." flush>
      <template #actions><Button variant="outline" size="sm" :disabled="chain.loading.value || chain.refreshing.value" @click="chain.refresh()"><ShieldCheck /> Check for tampering</Button></template>
      <div v-if="verdicts.length || chain.error.value" class="space-y-1.5 border-b px-5 py-3 text-[13px]">
        <p v-if="chain.error.value" class="text-destructive">{{ chain.error.value.message }}</p>
        <p v-for="v in verdicts" :key="v.text"><Status :tone="v.tone" class="items-start">{{ v.text }}</Status></p>
      </div>
      <div class="flex flex-wrap items-center gap-2 border-b px-5 py-2.5">
        <Input v-model="find" class="h-8 w-52 text-[13px]" placeholder="Find on this page" aria-label="Find on this page" />
        <Select v-model="days" aria-label="Period" :options="[{ value: '1', label: 'Last day' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last year' }]" />
        <Select v-model="source" aria-label="Where" :options="[{ value: 'all', label: 'Everywhere' }, { value: 'api', label: 'Through the API' }, { value: 'server', label: 'On the server' }]" />
        <Select v-model="event" aria-label="Kind" :options="EVENTS" />
        <Select v-model="app" class="max-w-44" aria-label="App" :options="[{ value: '', label: 'Every app' }, ...apps.map((a) => ({ value: a, label: a }))]" />
        <Check v-model="reads" class="ml-1" label="Also who read this page" />
      </div>
      <InfoBanner v-if="serverMissing" class="m-3">{{ serverMissing }}</InfoBanner>
      <Remote v-slot="{}" :from="trail" what="Audit trail" height="360px" bare>
        <DataTable
          label="Audit trail"
          :class="trail.refreshing.value ? 'opacity-60 transition-opacity' : ''"
          :rows="shown"
          :row-key="(r) => r.key"
          :empty="find && rows.length ? 'Nothing on this page matches.' : filtered ? 'Nothing recorded with these filters.' : 'Nothing recorded in this period.'"
          :columns="[
            { key: 'at', label: 'When', class: 'w-32' },
            { key: 'who', label: 'Who' },
            { key: 'what', label: 'What' },
            { key: 'from', label: 'From', mono: true, from: 'lg' },
            { key: 'result', label: 'Result' },
          ]"
        >
          <template #at="{ row }"><span class="whitespace-nowrap text-muted-foreground" :title="fullDate(row.at)">{{ ago(row.at) }}</span></template>
          <template #who="{ row }"><span class="font-medium">{{ row.who }}</span><span v-if="row.note" class="block max-w-[26ch] truncate text-xs text-muted-foreground" :title="row.note">{{ row.note }}</span></template>
          <template #what="{ row }">
            <span class="block text-xs text-muted-foreground">{{ row.kind }}<template v-if="row.app"> on <AppLink :app="row.app" class="text-foreground" /></template></span>
            <span class="selectable break-words font-mono text-[12.5px]">{{ row.command || row.what }}</span>
          </template>
          <template #from="{ row }">{{ row.from }}<span v-if="row.via" class="block text-xs text-muted-foreground">through {{ row.via }}</span></template>
          <template #result="{ row }"><Status :tone="row.result.tone">{{ row.result.word }}</Status></template>
        </DataTable>
        <div v-if="pages > 1" class="flex items-center gap-2 border-t px-5 py-2.5 text-[13px] text-muted-foreground">
          <span class="flex-1">Page {{ page }} of {{ pages }}, {{ count(meta.total ?? 0, "record") }}</span>
          <Button variant="outline" size="sm" :disabled="page <= 1 || trail.refreshing.value" @click="page -= 1"><ChevronLeft /> Newer</Button>
          <Button variant="outline" size="sm" :disabled="page >= pages || trail.refreshing.value" @click="page += 1">Older <ChevronRight /></Button>
        </div>
        <p v-if="meta.truncated" class="border-t px-5 py-2.5 text-xs text-muted-foreground">{{ meta.truncated }}</p>
      </Remote>
      <template #note>The person beside a token is who the client said it was. Who did something on the server is read by the server itself, and root keeps a copy that is sealed every night.</template>
    </Section>
  </ServerPage>
</template>
