<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { confirm } from "../../../ui/confirm";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";
import { useApp } from "../useApp";

/** Where a Laravel app keeps its cache, sessions and queues: with the others
 *  of the server, or in a Valkey only it can read. */
interface Row {
  app?: string;
  uses?: "own" | "shared" | "external" | "none";
  port?: number;
  instance?: string | null;
  memory?: string;
  keys?: number | null;
}
const { name, data } = useApp();
const { run, isBusy } = useActions();
const valkey = useServerData<{ apps?: Row[]; shared?: string[] }>("valkey", (api) => api.get("/valkey"));
const row = computed(() => valkey.data.value?.apps?.find((app) => app.app === name) ?? null);
const others = computed(() => (valkey.data.value?.shared ?? []).filter((app) => app !== name).length);
const uses = computed(() => row.value?.uses ?? "none");
const SAID: Record<string, { tone: Tone; word: string }> = {
  own: { tone: "ok", word: "Its own" },
  shared: { tone: "warn", word: "Shared" },
  external: { tone: "idle", word: "Elsewhere" },
  none: { tone: "idle", word: "Not used" },
};
const reads = ["valkey", data("status")];

async function isolate(): Promise<void> {
  const yes = await confirm({ title: `Give ${name} its own Valkey?`, body: "The app is in maintenance for the seconds it takes to copy its keys, and its workers restart.", action: "Give it its own", calm: true });
  if (yes) await run("valkey", (api) => api.post("/valkey/isolate", { app: name }), { label: `Valkey of ${name}`, done: `${name} has its own Valkey`, refresh: reads });
}
async function share(): Promise<void> {
  const yes = await confirm({ title: `Move ${name} back to the shared Valkey?`, body: "Every other app there can then read its cache, its sessions and its queues.", action: "Share again" });
  if (yes) await run("valkey", (api) => api.post("/valkey/share", { app: name }), { label: `Valkey of ${name}`, done: `${name} uses the shared Valkey`, refresh: reads });
}
async function restart(): Promise<void> {
  const yes = await confirm({ title: `Restart the Valkey of ${name}?`, body: "It saves what it holds, stops, and loads it again.", action: "Restart", calm: true });
  if (yes) await run("valkey/restart", (api) => api.post(`/valkey/${name}/restart`), { label: `Restart the Valkey of ${name}`, done: "Valkey restarted", refresh: reads });
}
</script>

<template>
  <Section title="Valkey" description="Holds the cache, the sessions and the queues of the app.">
    <template #actions><Status v-if="valkey.data.value" :tone="(SAID[uses] ?? SAID.none)?.tone ?? 'idle'">{{ (SAID[uses] ?? SAID.none)?.word }}</Status></template>
    <Remote :from="valkey" what="Valkey" height="4rem" bare>
      <template v-if="uses === 'own' && row">
        <Details :columns="2">
          <DetailRow label="Address" :value="`127.0.0.1:${row.port ?? ''}`" copy />
          <DetailRow label="State"><Status :tone="row.instance === 'running' ? 'ok' : 'bad'">{{ row.instance === "running" ? "Running" : "Stopped" }}</Status></DetailRow>
          <DetailRow label="Memory" :value="row.memory" />
          <DetailRow label="Keys" :value="typeof row.keys === 'number' ? row.keys.toLocaleString('en') : null" />
        </Details>
        <div class="mt-4 flex gap-2">
          <Button variant="outline" size="sm" :disabled="isBusy('valkey/restart')" @click="restart"><Spinner v-if="isBusy('valkey/restart')" class="size-3.5" />Restart</Button>
          <Button variant="ghost" size="sm" :disabled="isBusy('valkey')" @click="share">Share again</Button>
        </div>
      </template>
      <div v-else-if="uses === 'shared'" class="flex items-center gap-6">
        <p class="min-w-0 flex-1 text-[13px] leading-relaxed text-muted-foreground">{{ others ? `${others === 1 ? "Another app is" : `${others} other apps are`} on the same one, with the same password: each can read the sessions of the others.` : "No other app is there now, but the next one could read its sessions." }}</p>
        <Button variant="outline" size="sm" class="shrink-0" :disabled="isBusy('valkey')" @click="isolate"><Spinner v-if="isBusy('valkey')" class="size-3.5" />Give it its own</Button>
      </div>
      <p v-else class="text-[13px] text-muted-foreground">{{ uses === "external" ? "Its .env points at a Redis somewhere else, which Cipi leaves alone." : "Its .env does not use it." }}</p>
    </Remote>
  </Section>
</template>
