<script setup lang="ts">
import { Merge, RotateCw, ShieldCheck, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";

import { segment } from "../../api";
import { count, num } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";

interface ValkeyApp {
  app: string;
  uses: "own" | "shared" | "external" | "none" | string;
  port: number | null;
  instance: string | null;
  memory: string | null;
  keys: number | null;
}
interface Valkey {
  shared_port?: number;
  apps?: ValkeyApp[];
  shared?: string[];
}

const valkey = useServerData("valkey", (api) => api.get<Valkey>("/valkey"));
const { run, isBusy } = useActions();
const busy = computed(() => isBusy("valkey"));

const apps = computed(() => valkey.data.value?.apps ?? []);
const shared = computed(() => valkey.data.value?.shared ?? apps.value.filter((a) => a.uses === "shared").map((a) => a.app));
const port = computed(() => valkey.data.value?.shared_port ?? 6379);
const own = computed(() => apps.value.filter((a) => a.uses === "own").length);

function uses(row: ValkeyApp): { tone: Tone; word: string } {
  if (row.uses === "own") return row.instance && row.instance !== "running" ? { tone: "bad", word: `Its own, ${row.instance}` } : { tone: "ok", word: "Its own" };
  if (row.uses === "shared") return { tone: "warn", word: shared.value.length > 1 ? `Shared with ${count(shared.value.length - 1, "app")}` : "The shared one" };
  return row.uses === "external" ? { tone: "idle", word: "On another host" } : { tone: "idle", word: "Does not use it" };
}

const COPIES = "goes into maintenance mode for the seconds its keys take to copy, then its workers restart. Nobody is signed out and no queued job is lost.";
const isolate = (app: string): void =>
  void run("valkey", (api) => api.post("/valkey/isolate", { app }), {
    label: `Isolate the Valkey of ${app}`,
    confirm: { title: `Give ${app} a Valkey of its own?`, body: `It ${COPIES}`, action: "Isolate", calm: true, icon: ShieldCheck },
    refresh: ["valkey"],
  });
const isolateAll = (): void =>
  void run("valkey", (api) => api.post("/valkey/isolate", { all: true }), {
    label: "Isolate the Valkey of every app",
    confirm: { title: `Give ${count(shared.value.length, "app")} a Valkey of their own?`, body: `${shared.value.join(", ")}. Each ${COPIES}`, action: "Isolate all", calm: true, icon: ShieldCheck },
    refresh: ["valkey"],
  });
const share = (app: string): void =>
  void run("valkey", (api) => api.post("/valkey/share", { app }), {
    label: `Move ${app} to the shared Valkey`,
    confirm: { title: `Move ${app} back to the shared Valkey?`, body: "Its own instance is removed. Every other app on the shared one can then read its cache, sessions and queues.", action: "Share again", icon: Merge },
    refresh: ["valkey"],
  });
const restart = (app: string): void =>
  void run("valkey", (api) => api.post(`/valkey/${segment(app)}/restart`), {
    label: `Restart the Valkey of ${app}`,
    confirm: { title: `Restart the Valkey of ${app}?`, body: "It saves on the way down and loads on the way up. The app fails to reach it for that moment.", action: "Restart", calm: true, icon: RotateCw },
    done: `The Valkey of ${app} restarted`,
    refresh: ["valkey"],
  });
const flush = (): void =>
  void run("valkey", (api) => api.post("/valkey/flush-shared"), {
    label: "Empty the shared Valkey",
    confirm: { title: "Empty the shared Valkey?", body: `No app uses it any more: it holds their old cache, sessions and jobs. The keys on 127.0.0.1:${port.value} are deleted and its password changes.`, action: "Empty it", icon: Trash2 },
    done: "The shared Valkey is empty",
    refresh: ["valkey"],
  });
</script>

<template>
  <Remote v-slot="{}" :from="valkey" what="Valkey" height="240px">
    <Section
      title="Valkey per app"
      description="Laravel apps keep their cache, sessions and queues here. On the shared instance every app has the same password, so each can read the others' keys. One with its own instance, port, password and memory limit cannot be read."
      flush
    >
      <template #actions>
        <Button v-if="shared.length" variant="outline" size="sm" :disabled="busy" @click="shared.length === 1 ? isolate(shared[0] ?? '') : isolateAll()">
          <ShieldCheck /> {{ shared.length === 1 ? `Isolate ${shared[0]}` : `Isolate all ${shared.length}` }}
        </Button>
        <Button v-else-if="own" variant="outline" size="sm" :disabled="busy" @click="flush"><Trash2 /> Empty the shared one</Button>
      </template>
      <DataTable
        label="Valkey per app"
        :rows="apps"
        :row-key="(a) => a.app"
        empty="No Laravel app on this server."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'uses', label: 'Instance' },
          { key: 'address', label: 'Address', mono: true, from: 'lg' },
          { key: 'memory', label: 'Memory', align: 'right', mono: true, from: 'md' },
          { key: 'keys', label: 'Keys', align: 'right', mono: true, from: 'md' },
          { key: 'actions', label: '', align: 'right', class: 'w-14' },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" /></template>
        <template #uses="{ row }"><Status :tone="uses(row).tone">{{ uses(row).word }}</Status></template>
        <template #address="{ row }">{{ row.uses === "own" && row.port ? `127.0.0.1:${row.port}` : row.uses === "shared" ? `127.0.0.1:${port}` : "-" }}</template>
        <template #keys="{ row }">{{ num(row.keys)?.toLocaleString("en-US") ?? "-" }}</template>
        <template #actions="{ row }">
          <RowMenu
            :name="row.app"
            :busy="busy"
            :actions="[
              row.uses === 'shared' && { label: 'Give it its own', icon: ShieldCheck, run: () => isolate(row.app) },
              row.uses === 'own' && { label: 'Restart', icon: RotateCw, run: () => restart(row.app) },
              row.uses === 'own' && { label: 'Move to the shared one', icon: Merge, danger: true, run: () => share(row.app) },
            ]"
          />
        </template>
      </DataTable>
      <template #note>
        New Laravel apps get their own from the start.
        <template v-if="!shared.length && own">No app uses the shared one any more, but it still holds their old keys and every app has known its password. Empty it.</template>
      </template>
    </Section>
  </Remote>
</template>
