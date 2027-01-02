<script setup lang="ts">
import { Download, ExternalLink, Link2, Plus, RefreshCw, Search, Server as ServerIcon } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import { pasteCipiLink } from "@/areas/vault/cipiLink";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { importableServers, reorderServers } from "../../api";
import { addingServer, importingServers } from "../../connections/dialogs";
import { count } from "../../lib/format";
import { serviceTone } from "../../lib/status";
import Figure from "../../ui/Figure.vue";
import Figures from "../../ui/Figures.vue";
import { useFleet } from "../../useFleet";
import { useServers } from "../../useServers";
import FleetRow from "./FleetRow.vue";

const { servers, loading, error, refresh: readList } = useServers();
const { rows, checkedAt, reading, newest, refresh } = useFleet();

const ORDER = "cipi.servers.fleet.order";
const order = ref(localStorage.getItem(ORDER) === "mine" ? "mine" : "problems");
watch(order, (value) => localStorage.setItem(ORDER, value));
const filter = ref("");

const shown = computed(() => {
  const wanted = filter.value.trim().toLowerCase();
  const found = rows.value.filter(({ server, pulse }) => !wanted || [server.name, server.url, server.ip, server.hostname, pulse.status?.ip].some((v) => v?.toLowerCase().includes(wanted)));
  return order.value === "mine" ? found : [...found].sort((a, b) => a.rank - b.rank);
});
const active = computed(() => rows.value.filter((r) => !r.server.paused));
const totals = computed(() => {
  const answering = active.value.filter((r) => r.pulse.status && !r.pulse.error);
  const services = answering.flatMap((r) => r.pulse.status?.services ?? []);
  return {
    asked: active.value.some((r) => r.pulse.at || r.pulse.error),
    answering: answering.length,
    silent: active.value.filter((r) => r.pulse.error).length,
    problems: rows.value.reduce((sum, r) => sum + r.problems.length, 0),
    apps: answering.reduce((sum, r) => sum + (r.pulse.status?.apps ?? 0), 0),
    running: services.filter((s) => serviceTone(s.state) === "ok").length,
    services: services.filter((s) => serviceTone(s.state) !== "idle").length,
    behind: rows.value.filter((r) => r.behind).length,
  };
});
const checked = computed(() => (checkedAt.value ? new Date(checkedAt.value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null));

const profiles = ref(0);
watch(
  () => !loading.value && servers.value.length === 0,
  async (empty) => {
    if (empty) profiles.value = await importableServers().then((found) => found.filter((p) => !p.problem).length).catch(() => 0);
  },
  { immediate: true },
);

function move(id: string, by: -1 | 1): void {
  const ids = servers.value.map((s) => s.id);
  const from = ids.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  void toastOnError("Could not change the order", () => reorderServers(ids));
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Fleet">
      <template v-if="servers.length" #actions>
        <Button variant="ghost" size="icon" class="size-8" :disabled="reading" aria-label="Check every server again" title="Check every server again" @click="refresh()">
          <RefreshCw :class="reading ? 'animate-spin' : ''" />
        </Button>
        <Button variant="outline" size="sm" @click="importingServers = true"><Download /> Import</Button>
        <Button variant="outline" size="sm" @click="pasteCipiLink"><Link2 /> Paste a link</Button>
        <Button size="sm" @click="addingServer = true"><Plus /> Add server</Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="grid flex-1 place-items-center"><Spinner class="size-5" /></div>
    <EmptyState v-else-if="error && !servers.length" page :icon="ServerIcon" title="The list of servers could not be read" :description="error.message">
      <Button variant="outline" @click="readList">Try again</Button>
    </EmptyState>
    <EmptyState
      v-else-if="!servers.length"
      page
      :icon="ServerIcon"
      title="Bring your servers here"
      description="Cipi turns an Ubuntu server into a host for Laravel, Node and WordPress apps, with deploys, databases, certificates and backups. Connect a server that runs it and manage all of it from this window."
    >
      <div class="flex flex-wrap justify-center gap-2">
        <Button @click="addingServer = true"><Plus /> Connect a server</Button>
        <Button variant="outline" @click="pasteCipiLink"><Link2 /> Paste a Cipi link</Button>
        <Button v-if="profiles" variant="outline" @click="importingServers = true"><Download /> Import {{ count(profiles, "server") }} from cipi-cli</Button>
        <Button variant="outline" @click="openInBrowser('https://cipi.sh/docs')"><ExternalLink /> Read about Cipi</Button>
      </div>
    </EmptyState>

    <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-[1280px] space-y-5 px-6 pb-16 pt-6">
        <InfoBanner v-if="error" variant="destructive">{{ error.message }}</InfoBanner>
        <Figures>
          <Figure
            label="Answering"
            :value="totals.asked ? totals.answering : null"
            :of="active.length"
            :tone="totals.silent ? 'bad' : undefined"
            :note="totals.silent ? `${count(totals.silent, 'server')} not answering` : active.length < servers.length ? `${servers.length - active.length} paused` : 'Every server'"
          />
          <Figure
            label="To look at"
            :value="totals.asked ? totals.problems : null"
            :tone="totals.problems ? 'warn' : undefined"
            :note="!totals.asked ? undefined : totals.problems ? 'Listed with their server' : 'Services, checks and disks are fine'"
          />
          <Figure label="Apps" :value="totals.asked ? totals.apps : null" :note="totals.asked ? `${totals.running} of ${totals.services} services running` : undefined" />
          <Figure label="Newest Cipi" :value="newest || null" :note="totals.behind ? `${count(totals.behind, 'server')} behind` : 'Same on every server'" />
        </Figures>

        <div class="flex items-center gap-3">
          <SegmentedControl
            v-if="servers.length > 1"
            v-model="order"
            variant="plain"
            aria-label="Order of the servers"
            :options="[
              { value: 'problems', label: 'Problems first' },
              { value: 'mine', label: 'My order' },
            ]"
          />
          <div v-if="servers.length > 5" class="relative w-60">
            <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
            <Input v-model="filter" class="h-8 pl-8 text-[13px]" placeholder="Find a server" aria-label="Find a server" />
          </div>
          <p v-if="checked" class="ml-auto text-xs text-muted-foreground">Checked at <span class="font-mono">{{ checked }}</span>, every 30 s while this page is open</p>
        </div>

        <div class="space-y-3">
          <FleetRow
            v-for="(row, i) in shown"
            :key="row.server.id"
            :row="row"
            :up="order === 'mine' && !filter && i > 0"
            :down="order === 'mine' && !filter && i < shown.length - 1"
            @refresh="refresh(row.server.id)"
            @move="move(row.server.id, $event)"
          />
          <EmptyState v-if="!shown.length" :icon="Search" title="No server matches" :description="`Nothing here is called “${filter}”.`">
            <Button variant="outline" size="sm" @click="filter = ''">Clear the search</Button>
          </EmptyState>
        </div>
      </div>
    </div>
  </div>
</template>
