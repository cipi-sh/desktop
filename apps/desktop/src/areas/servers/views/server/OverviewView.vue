<script setup lang="ts">
import { ArrowRight, RotateCw } from "lucide-vue-next";
import { computed } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { count, date, moment, num, sizeOf, str } from "../../lib/format";
import { useIntervalFn } from "../../lib/interval";
import { newestOf, newer, problemsOf, readChecks, readHealth, readStatus, serviceTone } from "../../lib/status";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Gauge from "../../ui/Gauge.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServer, useServerData } from "../../useServer";
import { useServers } from "../../useServers";

const { id, server } = useServer();
const { servers } = useServers();
const { run, isBusy } = useActions();

const status = useServerData("status", async (api) => readStatus(await api.get("/status")));
const services = useServerData("services", (api) => api.get<Record<string, unknown>[]>("/services"));
const monitor = useServerData("monitor", (api) => api.get("/monitor"));
const health = useServerData("health", (api) => api.get("/health"));
const all = [status, services, monitor, health];

const checks = computed(() => readChecks(monitor.data.value).checks);
const probes = computed(() => readHealth(health.data.value));
const problems = computed(() => problemsOf(status.data.value, checks.value, probes.value));
const listed = computed(() =>
  services.data.value
    ? services.data.value.map((s) => ({ name: str(s.name), state: str(s.status) || "unknown", since: s.since }))
    : (status.data.value?.services ?? []).map((s) => ({ ...s, since: null as unknown })),
);
const newest = computed(() => newestOf(servers.value.map((s) => s.cipi ?? "")));
const behind = computed(() => (status.data.value?.cipi && newer(newest.value, status.data.value.cipi) > 0 ? newest.value : null));
const watched = computed(() => [
  monitor.data.value ? count(checks.value.filter((c) => c.enabled).length, "check") : "",
  health.data.value ? count(probes.value.length, "app") + " answered" : "",
]);

const refresh = (): void => void Promise.all(all.map((r) => r.refresh()));
useIntervalFn(() => void status.refresh(), 30_000);

function restart(name: string): void {
  void run(`restart/${name}`, (api) => api.post(`/services/${name}/restart`), {
    label: `Restart ${name}`,
    confirm: {
      title: `Restart ${name}?`,
      body: name === "nginx" || name.startsWith("php") ? "Every site it serves stops answering for a moment." : "What uses it waits, or fails, for the moment it takes.",
      action: `Restart ${name}`,
      calm: true,
      icon: RotateCw,
    },
    done: `${name} restarted`,
    refresh: ["services", "status"],
  });
}
</script>

<template>
  <ServerPage title="Overview" :refreshing="all.some((r) => r.refreshing.value)" @refresh="refresh">
    <Remote v-slot="{ data }" :from="status" what="The status of the server" height="420px">
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Section :title="server?.name">
          <Details>
            <DetailRow label="Address" :value="data.ip ?? server?.ip" copy />
            <DetailRow v-if="data.ipv6" label="IPv6" :value="data.ipv6" copy hint="For an AAAA record" />
            <DetailRow label="Host name" :value="data.hostname" copy />
            <DetailRow label="System" :value="data.os" />
            <DetailRow label="Up for" :value="data.uptime" />
            <DetailRow label="Cipi">
              <span class="font-mono text-[12.5px]">{{ data.cipi || "-" }}</span>
              <RouterLink v-if="behind" :to="`/servers/${id}/updates`" class="ml-3 text-warning underline-offset-4 hover:underline">{{ behind }} runs on another server</RouterLink>
            </DetailRow>
            <DetailRow label="Apps">
              <RouterLink :to="`/servers/${id}/apps`" class="text-brand underline-offset-4 hover:underline">{{ count(data.apps, "app") }}</RouterLink>
            </DetailRow>
          </Details>
        </Section>

        <div class="space-y-6">
          <Section title="In use now">
            <div class="grid gap-5">
              <Gauge label="CPU" :percent="data.cpu" />
              <Gauge
                label="Memory"
                :percent="data.memory.percent"
                :warn="85"
                :bad="95"
                :detail="sizeOf(data.memory.usedMb, data.memory.totalMb)"
              />
              <Gauge label="Disk" :percent="data.disk.percent" :warn="80" :detail="data.disk.total ? `${data.disk.used} / ${data.disk.total}` : undefined" />
            </div>
            <div class="mt-4 flex gap-4 border-t pt-3 text-[13px]">
              <RouterLink :to="`/servers/${id}/monitoring`" class="text-brand underline-offset-4 hover:underline">See the history</RouterLink>
              <RouterLink :to="`/servers/${id}/monitoring?tab=disk`" class="text-brand underline-offset-4 hover:underline">What fills the disk</RouterLink>
            </div>
          </Section>

          <Section title="To look at" flush>
            <ul v-if="problems.length">
              <li v-for="problem in problems" :key="problem.text" class="border-b last:border-b-0">
                <RouterLink :to="`/servers/${id}/${problem.page}`" class="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
                  <Status class="flex-1" :tone="problem.tone">{{ problem.text }}</Status>
                  <ArrowRight class="size-4 text-faint" aria-hidden="true" />
                </RouterLink>
              </li>
            </ul>
            <p v-else class="flex items-center gap-2 px-5 py-4 text-[13px]">
              <Status tone="ok">Nothing.</Status>
              <span class="text-muted-foreground">{{ watched.filter(Boolean).join(", ") }}.</span>
            </p>
          </Section>
        </div>
      </div>

      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Services" flush>
          <template #actions>
            <RouterLink :to="`/servers/${id}/services`" class="text-[13px] text-brand underline-offset-4 hover:underline">All services</RouterLink>
          </template>
          <ul>
            <li v-for="service in listed" :key="service.name" class="flex h-10 items-center gap-4 border-b px-5 text-[13px] last:border-b-0">
              <span class="w-40 truncate font-mono text-[12.5px]">{{ service.name }}</span>
              <Status class="w-28" :tone="serviceTone(service.state)">{{ service.state.replace(/_/g, " ") }}</Status>
              <span class="hidden flex-1 truncate text-xs text-muted-foreground md:block">{{ date(service.since) ? `since ${moment(service.since)}` : "" }}</span>
              <Button
                variant="ghost"
                size="sm"
                class="ml-auto h-7"
                :disabled="serviceTone(service.state) === 'idle' || isBusy(`restart/${service.name}`)"
                :aria-label="`Restart ${service.name}`"
                @click="restart(service.name)"
              >
                <Spinner v-if="isBusy(`restart/${service.name}`)" class="size-3.5" />
                <RotateCw v-else /> Restart
              </Button>
            </li>
            <li v-if="!listed.length" class="px-5 py-6 text-center text-[13px] text-muted-foreground">The server listed no services.</li>
          </ul>
        </Section>
        <Section title="PHP" flush>
          <template #actions>
            <RouterLink :to="`/servers/${id}/php`" class="text-[13px] text-brand underline-offset-4 hover:underline">Manage</RouterLink>
          </template>
          <ul>
            <li v-for="php in data.php" :key="php.version" class="flex h-10 items-center gap-3 border-b px-5 text-[13px] last:border-b-0">
              <span class="flex-1 font-mono text-[12.5px]">{{ php.version }}</span>
              <span class="text-xs text-muted-foreground">{{ count(num(php.pools) ?? 0, "pool") }}</span>
              <Status :tone="serviceTone(php.state)">{{ php.state || "unknown" }}</Status>
            </li>
            <li v-if="!data.php.length" class="px-5 py-6 text-center text-[13px] text-muted-foreground">No PHP on this server.</li>
          </ul>
        </Section>
      </div>
    </Remote>
  </ServerPage>
</template>
