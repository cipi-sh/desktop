<script setup lang="ts">
import { ArrowUpCircle, Download, Star, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../api";
import { str } from "../../lib/format";
import AppLinks from "../../ui/AppLinks.vue";
import Check from "../../ui/Check.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useActions, useServerData } from "../../useServer";
import Toolchain from "./Toolchain.vue";

interface Runtime {
  /** `22`, or `system` for the package of the distribution. */
  major: string;
  version: string | null;
  default?: boolean;
  apps?: string[];
}
const OFFERED = ["26", "24", "22", "20"];

const node = useServerData("node", (api) => api.get<Runtime[]>("/node"));
const { run, isBusy } = useActions();

const runtimes = computed(() => (node.data.value ?? []).map((r) => ({ ...r, major: str(r.major), apps: r.apps ?? [] })));
const missing = computed(() => OFFERED.filter((m) => !runtimes.value.some((r) => r.major === m)));
const chosen = ref("");
const major = computed({
  get: () => (missing.value.includes(chosen.value) ? chosen.value : (missing.value[0] ?? "")),
  set: (v) => (chosen.value = v),
});
const restart = ref(false);
const named = (r: Runtime): string => (r.major === "system" ? "the system's Node" : `Node ${r.major}`);

const install = (): void =>
  void run("node", (api) => api.post("/node/install", { major: major.value }), { label: `Install Node ${major.value}`, done: `Node ${major.value} installed`, refresh: ["node"] });

function upgrade(runtime?: Runtime): void {
  const body = { ...(runtime ? { major: runtime.major } : {}), ...(restart.value ? { restart: true } : {}) };
  void run("node", (api) => api.post("/node/upgrade", body), {
    label: runtime ? `Upgrade ${named(runtime)}` : "Upgrade every Node",
    confirm: {
      title: runtime ? `Upgrade ${named(runtime)}?` : "Upgrade every Node?",
      body: `The latest patch of ${runtime ? "that version" : "each version"} is installed. ${restart.value ? "The apps that render on the server move to it now, without downtime." : "A running app takes it at its next deploy."}`,
      action: "Upgrade",
      calm: true,
      icon: ArrowUpCircle,
    },
    done: "Node is up to date",
    refresh: ["node"],
  });
}

const makeDefault = (runtime: Runtime): void =>
  void run("node", (api) => api.put("/node/default", { major: runtime.major }), {
    label: `Make ${named(runtime)} the default`,
    confirm: { title: `Make ${named(runtime)} the default?`, body: "Building assets and running npm use it from now on. Node apps keep the version they have.", action: "Make default", calm: true, icon: Star },
    done: `${named(runtime)} is the default`,
    refresh: ["node"],
  });

const remove = (runtime: Runtime): void =>
  void run("node", (api) => api.delete(`/node/${segment(runtime.major)}`), {
    label: `Remove ${named(runtime)}`,
    confirm: { title: `Remove ${named(runtime)}?`, body: "No app uses it. It can be installed again at any time.", action: `Remove ${named(runtime)}`, icon: Trash2 },
    done: `${named(runtime)} removed`,
    refresh: ["node"],
  });
</script>

<template>
  <ServerPage title="Node, Rust and Go" :refreshing="node.refreshing.value" @refresh="node.refresh()">
    <Remote :from="node" what="Node" height="200px">
      <Section title="Node" description="Official builds, side by side. The default builds the assets of Laravel apps; a Node app keeps the version it was given." flush>
        <template #actions>
          <template v-if="missing.length">
            <Select v-model="major" :options="missing.map((m) => ({ value: m, label: `Node ${m}` }))" aria-label="Version to install" />
            <Button variant="outline" size="sm" :disabled="isBusy('node')" @click="install"><Download /> Install Node {{ major }}</Button>
          </template>
          <Button v-if="runtimes.some((r) => r.major !== 'system')" variant="outline" size="sm" :disabled="isBusy('node')" @click="upgrade()"><ArrowUpCircle /> Upgrade all</Button>
        </template>
        <DataTable
          label="Node versions"
          :rows="runtimes"
          :row-key="(r) => r.major"
          empty="No Node on this server. Install one to build assets or run a Node app."
          :columns="[
            { key: 'major', label: 'Version' },
            { key: 'version', label: 'Exact version', mono: true },
            { key: 'apps', label: 'Used by' },
            { key: 'actions', label: '', align: 'right', class: 'w-14' },
          ]"
        >
          <template #major="{ row }">
            <span class="font-medium">{{ row.major === "system" ? "System Node" : `Node ${row.major}` }}</span>
            <span v-if="row.default" class="ml-3 text-xs text-muted-foreground">Default</span>
          </template>
          <template #apps="{ row }"><AppLinks :apps="row.apps" none="No app" /></template>
          <template #actions="{ row }">
            <RowMenu
              :name="named(row)"
              :busy="isBusy('node')"
              :actions="[
                row.major !== 'system' && { label: 'Upgrade to the latest patch', icon: ArrowUpCircle, run: () => upgrade(row) },
                !row.default && { label: 'Make default', icon: Star, run: () => makeDefault(row) },
                row.major !== 'system' && {
                  label: 'Remove',
                  icon: Trash2,
                  danger: true,
                  blocked: row.apps.length ? `Used by ${row.apps.join(', ')}` : row.default ? 'It is the default: make another one the default first' : null,
                  run: () => remove(row),
                },
              ]"
            />
          </template>
        </DataTable>
        <template #note>
          <Check v-model="restart" label="When upgrading, move running apps at once" hint="Apps that render on the server switch to the new version without downtime. Otherwise each takes it at its next deploy." />
        </template>
      </Section>
    </Remote>
    <Toolchain kind="rust" />
    <Toolchain kind="go" />
  </ServerPage>
</template>
