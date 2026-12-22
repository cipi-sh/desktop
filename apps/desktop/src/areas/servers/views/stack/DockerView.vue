<script setup lang="ts">
import { Download, FileText, KeyRound, LogIn, Play, Plus, RefreshCw, RotateCw, Square, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";

import { answerOf, segment } from "../../api";
import { dockerTone, dockerWord, origin, type Docker, type DockerService } from "../../lib/docker";
import AppLink from "../../ui/AppLink.vue";
import Check from "../../ui/Check.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import FormDialog from "../../ui/FormDialog.vue";
import OnceDialog, { type OnceRow } from "../../ui/OnceDialog.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";
import AddService from "./docker/AddService.vue";
import RegistryLogin from "./docker/RegistryLogin.vue";
import ServiceLogs from "./docker/ServiceLogs.vue";

const docker = useServerData("docker", (api) => api.get<Docker>("/docker"));
const { run, isBusy } = useActions();
const services = computed(() => docker.data.value?.services ?? []);
const registries = computed(() => docker.data.value?.registries ?? []);
const version = computed(() => (docker.data.value?.version ?? "").match(/\d+(\.\d+)+/)?.[0] ?? "");

const adding = ref(false);
const signingIn = ref(false);
const logsOf = ref<DockerService | null>(null);
const removing = ref<DockerService | null>(null);
const purge = ref(false);
const variables = ref<{ service: DockerService; rows: OnceRow[] } | null>(null);
const at = (s: DockerService): string => `/docker/services/${segment(s.name)}`;

const install = (): void =>
  void run("docker", (api) => api.post("/docker/install"), {
    label: "Install Docker",
    confirm: { title: "Install Docker?", body: "From Ubuntu's own packages, with its logs rotated and its ports kept to this server. Nothing changes for the apps.", action: "Install Docker", calm: true, icon: Download },
    refresh: ["docker"],
  });
const act = (s: DockerService, what: "start" | "stop" | "restart" | "pull"): void => {
  const LABEL = { start: `Start ${s.name}`, stop: `Stop ${s.name}`, restart: `Restart ${s.name}`, pull: `Update ${s.name}` };
  const DONE = { start: `${s.name} started`, stop: `${s.name} stopped`, restart: `${s.name} restarted`, pull: `${s.name} updated` };
  void run(`docker/${s.name}`, (api) => api.post(`${at(s)}/${what}`), {
    label: LABEL[what],
    confirm: what === "stop" ? { title: `Stop ${s.name}?`, body: "An app that uses it gets errors until it is started again.", action: `Stop ${s.name}`, icon: Square } : undefined,
    done: DONE[what],
    refresh: ["docker"],
  });
};
const remove = (): void => {
  const s = removing.value;
  if (!s) return;
  void run(`docker/${s.name}`, (api) => api.delete(at(s), { query: { purge: purge.value ? 1 : undefined } }), {
    label: `Remove ${s.name}`,
    done: `${s.name} removed`,
    refresh: ["docker"],
    accepted: () => (removing.value = null),
  });
};
function askRemove(s: DockerService): void {
  purge.value = false;
  removing.value = s;
}
const showVariables = (s: DockerService): void =>
  void run(`docker/${s.name}/env`, (api) => api.get(`${at(s)}/env`), {
    label: `Read the variables of ${s.name}`,
    accepted: (reply) => {
      const said = answerOf<{ app_env?: string[]; env?: Record<string, unknown> }>(reply);
      const lines = said.app_env ?? [];
      const own = Object.entries(said.env ?? {}).map(([name, value]) => ({ label: name, value: String(value), masked: true }));
      variables.value = { service: s, rows: [...(lines.length ? [{ label: "Lines for the app's .env", value: lines.join("\n"), masked: true }] : []), ...own] };
    },
  });
const signOut = (registry: string): void =>
  void run("docker/registry", (api) => api.delete(`/docker/registries/${segment(registry)}`), {
    label: `Sign out of ${registry}`,
    confirm: { title: `Sign out of ${registry}?`, body: "Its credentials leave the server. What runs keeps running, but its private images cannot be pulled until Docker signs in again.", action: "Sign out" },
    done: `Signed out of ${registry}`,
    refresh: ["docker"],
  });
const updateLabel = (s: DockerService): string => (s.kind !== "project" ? "Pull the image again" : s.source?.type === "git" ? "Update from the repository" : "Pull and rebuild");
</script>

<template>
  <ServerPage title="Docker" :refreshing="docker.refreshing.value" @refresh="docker.refresh()">
    <Remote v-slot="{ data }" :from="docker" what="Docker" height="260px">
      <Section v-if="!data.installed" title="Docker" description="For what an app needs beside it and Cipi does not run: a mail catcher for staging, a PDF engine, a message broker. Any image, or a Compose project of yours.">
        <template #actions><Button size="sm" :disabled="isBusy('docker')" @click="install"><Download /> Install Docker</Button></template>
        <Status tone="idle">Not installed</Status>
        <template #note>Installing it changes nothing for the apps. The ports of its services are open to this server only.</template>
      </Section>
      <template v-else>
        <Section title="Services" :description="`Containers beside the apps, each with a limit of memory and CPU. Reachable from this server only. Docker ${version}.`" :count="services.length" flush>
          <template #actions><Button size="sm" @click="adding = true"><Plus /> Add service</Button></template>
          <DataTable
            label="Docker services"
            :rows="services"
            :row-key="(s) => s.name"
            empty="No service yet. Add one from a preset, an image, a compose file or a repository."
            :columns="[
              { key: 'name', label: 'Service' },
              { key: 'status', label: 'State' },
              { key: 'ports', label: 'Address' },
              { key: 'limits', label: 'Limits', from: 'lg' },
              { key: 'app', label: 'App', from: 'md' },
              { key: 'actions', label: '', align: 'right', class: 'w-14' },
            ]"
          >
            <template #name="{ row }">
              <span class="font-medium">{{ row.name }}</span>
              <span class="block max-w-[36ch] truncate font-mono text-xs text-muted-foreground" :title="origin(row)">{{ origin(row) }}</span>
              <span v-if="row.containers?.length" class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><Status v-for="c in row.containers" :key="c.service" :tone="dockerTone(c.status ?? '')" class="!text-xs"><span :title="c.build ? 'Built here' : (c.image ?? '')">{{ c.service }}</span></Status></span>
            </template>
            <template #status="{ row }"><Status :tone="dockerTone(row.status)" :busy="isBusy(`docker/${row.name}`)">{{ dockerWord(row.status) }}</Status></template>
            <template #ports="{ row }">
              <span v-if="!row.ports.length" class="text-faint">None</span>
              <span v-for="p in row.ports" :key="p.host" class="block text-xs text-muted-foreground"><CopyText :value="p.address" label="address" class="text-foreground" /> to {{ p.service ? `${p.service}:` : "" }}{{ p.container }}</span>
            </template>
            <template #limits="{ row }"><span class="text-muted-foreground">{{ row.memory }}, {{ row.cpus }} CPU{{ row.kind === "project" ? " each" : "" }}</span></template>
            <template #app="{ row }"><AppLink v-if="row.app" :app="row.app" /><span v-else class="text-faint">None</span></template>
            <template #actions="{ row }">
              <RowMenu
                :name="row.name"
                :busy="isBusy(`docker/${row.name}`)"
                :actions="[
                  { label: 'Read its log', icon: FileText, run: () => (logsOf = row) },
                  ['running', 'partial'].includes(row.status) ? { label: 'Restart', icon: RotateCw, run: () => act(row, 'restart') } : { label: 'Start', icon: Play, run: () => act(row, 'start') },
                  { label: updateLabel(row), icon: RefreshCw, run: () => act(row, 'pull') },
                  { label: 'See its variables', icon: KeyRound, run: () => showVariables(row) },
                  ['running', 'partial'].includes(row.status) && { label: 'Stop', icon: Square, danger: true, run: () => act(row, 'stop') },
                  { label: 'Remove', icon: Trash2, danger: true, run: () => askRemove(row) },
                ]"
              />
            </template>
          </DataTable>
        </Section>
        <Section title="Private registries" description="Where Docker is signed in, so that private images can be used. The credentials stay on the server." flush>
          <template #actions><Button variant="outline" size="sm" @click="signingIn = true"><LogIn /> Sign in to a registry</Button></template>
          <ul>
            <li v-for="registry in registries" :key="registry" class="flex h-11 items-center gap-4 border-b px-5 text-[13px] last:border-b-0">
              <span class="flex-1 font-mono text-[12.5px]">{{ registry }}</span>
              <Status tone="ok">Signed in</Status>
              <Button variant="ghost" size="sm" :disabled="isBusy('docker/registry')" @click="signOut(registry)">Sign out</Button>
            </li>
            <li v-if="!registries.length" class="px-5 py-5 text-[13px] text-muted-foreground">None: public images only.</li>
          </ul>
        </Section>
      </template>
      <AddService v-if="adding" :registries="registries" :taken="services.map((s) => s.name)" @close="adding = false" />
      <RegistryLogin v-if="signingIn" @close="signingIn = false" />
      <DialogFrame v-if="logsOf" open width="xl" :title="`Log of ${logsOf.name}`" @update:open="logsOf = null"><ServiceLogs :service="logsOf" /></DialogFrame>
      <OnceDialog v-if="variables" again :title="`Variables of ${variables.service.name}`" :rows="variables.rows" @close="variables = null">
        <p v-if="!variables.rows.length" class="text-[13px] text-muted-foreground">It has none.</p>
      </OnceDialog>
      <FormDialog
        :open="removing !== null"
        :title="`Remove ${removing?.name ?? ''}?`"
        :action="purge ? 'Remove with its data' : 'Remove service'"
        danger
        :busy="removing ? isBusy(`docker/${removing.name}`) : false"
        @update:open="removing = null"
        @submit="remove"
      >
        <p class="text-[13px] leading-relaxed text-muted-foreground">{{ removing?.kind === "project" ? "Its containers are stopped and deleted, with the images built here." : "Its container is stopped and deleted." }} An app that uses it gets errors.</p>
        <Check v-model="purge" label="Delete its data too" :hint="removing?.kind === 'project' ? 'Its folder, its volumes and its deploy key. Otherwise a project added again with the same name finds them.' : 'Otherwise a service added again with the same name finds it.'" />
      </FormDialog>
    </Remote>
  </ServerPage>
</template>
