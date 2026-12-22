<script setup lang="ts">
import { Download, Globe, KeyRound, Plus, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { answerOf, segment } from "../../api";
import { ago, count, size } from "../../lib/format";
import { isDomain } from "../../lib/rules";
import { isBucketName, isKeyName, isSize, scopeLabel, storageEnv, type AccessKey, type Bucket, type Storage } from "../../lib/storage";
import AppLinks from "../../ui/AppLinks.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import Figure from "../../ui/Figure.vue";
import Figures from "../../ui/Figures.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Meter from "../../ui/Meter.vue";
import OnceDialog, { type OnceRow } from "../../ui/OnceDialog.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../useServer";

const { id } = useServer();
const router = useRouter();
const storage = useServerData("storage", (api) => api.get<Storage>("/storage"));
const keys = useServerData("storage/keys", async (api) => (await api.get<{ keys?: AccessKey[] }>("/storage/keys")).keys ?? []);
const { run, isBusy } = useActions();
const buckets = computed(() => storage.data.value?.buckets ?? []);
const REFRESH = ["storage", "storage/keys"];

const install = (): void =>
  void run("storage", (api) => api.post("/storage/install"), {
    label: "Install the storage",
    confirm: { title: "Install Cipi Storage?", body: "Garage, an S3 server, from its own release with its checksum checked. It answers this server only until you give it an address.", action: "Install storage", calm: true, icon: Download },
    refresh: REFRESH,
  });

const bucketErrors = useFormErrors(["name", "quota"]);
const newBucket = ref<{ name: string; quota: string } | null>(null);
const createBucket = (): void => {
  const b = newBucket.value;
  if (!b) return;
  const quota = b.quota.trim().toUpperCase();
  void run("storage/bucket", (api) => api.post("/storage/buckets", { name: b.name, ...(quota ? { quota } : {}) }), {
    label: `Create the bucket ${b.name}`,
    done: `${b.name} created. Say who may use it.`,
    form: bucketErrors,
    refresh: REFRESH,
    accepted: () => (newBucket.value = null),
    after: () => void router.push(`/servers/${id}/storage/${b.name}`),
  });
};
const bucketReady = computed(() => !!newBucket.value && isBucketName(newBucket.value.name) && (!newBucket.value.quota.trim() || isSize(newBucket.value.quota.trim().toUpperCase())));
const about = (b: Bucket): string =>
  [b.lifecycle?.expire_days ? `expires after ${count(b.lifecycle.expire_days, "day")}` : "", b.cors?.length ? "open to other sites" : ""].filter(Boolean).join(", ");

const keyErrors = useFormErrors(["name"]);
const newKey = ref<string | null>(null);
const once = ref<OnceRow[] | null>(null);
const createKey = (): void => {
  const name = newKey.value?.trim() ?? "";
  void run("storage/key", (api) => api.post("/storage/keys", { name }), {
    label: `Create the key ${name}`,
    form: keyErrors,
    refresh: REFRESH,
    accepted: (reply) => {
      newKey.value = null;
      const said = answerOf<{ id?: string; secret?: string }>(reply);
      once.value = [
        { label: "Access key", value: said.id ?? "" },
        { label: "Secret key", value: said.secret ?? "", masked: true },
        { label: "Lines for a Laravel app's .env", value: storageEnv(storage.data.value ?? { installed: true }, undefined, said.id, said.secret), masked: true },
      ];
    },
  });
};
const deleteKey = (key: AccessKey): void =>
  void run("storage/key", (api) => api.delete(`/storage/keys/${segment(key.name)}`), {
    label: `Delete the key ${key.name}`,
    confirm: { title: `Delete the key ${key.name}?`, body: "Whatever uses it is refused from now on.", action: "Delete key", icon: Trash2 },
    done: `${key.name} deleted`,
    refresh: REFRESH,
  });

const endpointErrors = useFormErrors(["domain"]);
const endpoint = ref<string | null>(null);
const saveEndpoint = (): void => {
  const domain = endpoint.value?.trim().toLowerCase() ?? "";
  void run("storage/endpoint", (api) => api.put("/storage/endpoint", { domain }), { label: `Give the storage the address ${domain}`, form: endpointErrors, refresh: REFRESH, accepted: () => (endpoint.value = null) });
};
const closeEndpoint = (): void =>
  void run("storage/endpoint", (api) => api.delete("/storage/endpoint"), {
    label: "Keep the storage to this server",
    confirm: { title: "Keep the storage to this server?", body: `${storage.data.value?.endpoint} stops answering: whatever reaches the buckets from outside is cut off.`, action: "Keep it here" },
    done: "Only this server reaches it",
    refresh: REFRESH,
  });
</script>

<template>
  <ServerPage title="Storage" :refreshing="storage.refreshing.value" @refresh="(storage.refresh(), keys.refresh())">
    <Remote v-slot="{ data }" :from="storage" what="Storage" height="260px">
      <Section v-if="!data.installed" title="Cipi Storage" description="S3 object storage on this server, for uploads, images and exports: a bucket shared by several apps, with no cloud provider.">
        <template #actions><Button size="sm" :disabled="isBusy('storage')" @click="install"><Download /> Install storage</Button></template>
        <Status tone="idle">Not installed</Status>
        <template #note>Its data goes with the backups of the server, once those are set up.</template>
      </Section>
      <template v-else>
        <InfoBanner v-if="data.running === false" variant="destructive">Garage, the S3 server, does not answer. Restart it from Services.</InfoBanner>
        <Figures>
          <Figure label="Buckets" :value="data.totals?.buckets ?? buckets.length" :note="count(keys.data.value?.length ?? 0, 'key')" />
          <Figure label="Objects" :value="(data.totals?.objects ?? 0).toLocaleString('en-US')" note="in every bucket" />
          <Figure label="Stored" :value="size(data.totals?.bytes ?? 0)" :note="data.data" />
          <Figure label="Garage" :value="data.health ?? (data.running ? 'running' : 'stopped')" :tone="data.running === false || (data.health && data.health !== 'healthy') ? 'bad' : undefined" :note="data.version" />
        </Figures>
        <Section title="Buckets" description="Open one to say which apps and keys may use it, how much it holds, and whether anyone can read it." flush>
          <template #actions><Button size="sm" @click="(bucketErrors.clear(), (newBucket = { name: '', quota: '' }))"><Plus /> New bucket</Button></template>
          <DataTable
            label="Buckets"
            :rows="buckets"
            :row-key="(b) => b.name"
            empty="No bucket yet."
            :columns="[
              { key: 'name', label: 'Bucket' },
              { key: 'who', label: 'Read by' },
              { key: 'apps', label: 'Apps', from: 'md' },
              { key: 'stored', label: 'Stored' },
            ]"
          >
            <template #name="{ row }">
              <RouterLink :to="`/servers/${id}/storage/${row.name}`" class="font-medium underline-offset-4 hover:text-brand hover:underline">{{ row.name }}</RouterLink>
              <span v-if="about(row)" class="block text-xs text-muted-foreground">{{ about(row) }}</span>
            </template>
            <template #who="{ row }">
              <Status :tone="row.public ? 'warn' : 'ok'">{{ row.public ? "Anyone" : "Its keys only" }}</Status>
              <span v-if="row.public && row.domain" class="block font-mono text-xs text-muted-foreground">{{ row.domain }}</span>
            </template>
            <template #apps="{ row }"><AppLinks :apps="row.apps ?? []" /></template>
            <template #stored="{ row }">
              <span class="tabular-nums">{{ size(row.bytes) }}<span class="text-faint">{{ row.quota?.bytes ? ` of ${size(row.quota.bytes)}` : "" }}</span></span>
              <span v-if="row.quota?.bytes" class="mt-1.5 block w-28"><Meter :percent="(row.bytes / row.quota.bytes) * 100" :label="`Quota of ${row.name}`" /></span>
              <span v-else class="block text-xs text-muted-foreground">{{ count(row.objects, "object") }}</span>
            </template>
          </DataTable>
        </Section>
        <Section title="Keys" description="For what is not an app of this server: a partner, a backup tool, a front end that uploads." flush>
          <template #actions><Button variant="outline" size="sm" @click="(keyErrors.clear(), (newKey = ''))"><KeyRound /> New key</Button></template>
          <Remote v-slot="{ data: list }" :from="keys" what="Keys" height="120px" bare>
            <DataTable
              label="Keys of the storage"
              :rows="list"
              :row-key="(k) => k.id"
              empty="No key yet. Apps get theirs when a bucket is linked to them."
              :columns="[
                { key: 'name', label: 'Key' },
                { key: 'buckets', label: 'Reaches' },
                { key: 'actions', label: '', align: 'right', class: 'w-14' },
              ]"
            >
              <template #name="{ row }"><span class="font-medium">{{ row.name }}</span><span class="block text-xs"><CopyText :value="row.id" label="access key" /></span></template>
              <template #buckets="{ row }">
                <span v-if="!row.buckets?.length" class="text-faint">No bucket</span>
                <span v-for="b in row.buckets" :key="b.name" class="block"><span class="font-medium">{{ b.name }}</span> <span class="text-muted-foreground">{{ scopeLabel(b.scope).toLowerCase() }}</span></span>
              </template>
              <template #actions="{ row }"><RowMenu :name="row.name" :busy="isBusy('storage/key')" :actions="[{ label: 'Delete', icon: Trash2, danger: true, run: () => deleteKey(row) }]" /></template>
            </DataTable>
          </Remote>
        </Section>
        <Section title="Addresses" description="The apps of this server use the local one. Another server, a phone app or a backup tool needs an address of its own, with HTTPS.">
          <Details>
            <DetailRow label="From this server" :value="`http://${data.s3_endpoint}`" copy />
            <DetailRow label="From outside">
              <CopyText v-if="data.endpoint" :value="`https://${data.endpoint}`" label="address" />
              <Status v-else tone="idle">Closed</Status>
              <template #action>
                <Button v-if="data.endpoint" variant="ghost" size="sm" :disabled="isBusy('storage/endpoint')" @click="closeEndpoint">Close it</Button>
                <Button v-else variant="ghost" size="sm" :disabled="isBusy('storage/endpoint')" @click="(endpointErrors.clear(), (endpoint = ''))"><Globe /> Give it an address</Button>
              </template>
            </DetailRow>
            <DetailRow label="Region" :value="data.region" copy />
            <DetailRow label="On this server since" :value="ago(data.since)" />
            <DetailRow label="For a Laravel app"><CopyText :value="storageEnv(data)" label=".env lines" block /></DetailRow>
          </Details>
          <template #note>
            <span class="flex flex-wrap items-center gap-x-1.5">On the server only: <CopyText value="sudo cipi storage export" label="command" /> copies the data out, <CopyText value="sudo cipi storage key show NAME --secret" label="command" /> says a secret again.</span>
          </template>
        </Section>
      </template>
    </Remote>

    <FormDialog :open="newBucket !== null" title="New bucket" action="Create bucket" :busy="isBusy('storage/bucket')" :disabled="!bucketReady" :errors="bucketErrors" @update:open="newBucket = null" @submit="createBucket">
      <template v-if="newBucket">
        <Field v-slot="{ id: control, invalid }" label="Name" hint="3 to 63 lowercase letters, digits and dashes." :error="bucketErrors.fields.value.name"><Input :id="control" v-model="newBucket.name" class="font-mono" placeholder="media" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id: control, invalid }" label="Holds at most" optional hint="Such as 500M, 50G or 1T. Past it, uploads are refused." :error="bucketErrors.fields.value.quota"><Input :id="control" v-model="newBucket.quota" class="font-mono" placeholder="50G" :aria-invalid="invalid" /></Field>
        <p class="text-xs text-muted-foreground">It is private: nobody reads it until you say who.</p>
      </template>
    </FormDialog>
    <FormDialog :open="newKey !== null" title="New key" action="Create key" :busy="isBusy('storage/key')" :disabled="!isKeyName(newKey?.trim() ?? '')" :errors="keyErrors" @update:open="newKey = null" @submit="createKey">
      <Field v-slot="{ id: control, invalid }" label="Name" hint="Who or what it is for. It reaches no bucket until a bucket allows it." :error="keyErrors.fields.value.name"><Input :id="control" :model-value="newKey ?? ''" class="font-mono" placeholder="partner-acme" autocomplete="off" spellcheck="false" :aria-invalid="invalid" @update:model-value="newKey = String($event).toLowerCase()" /></Field>
    </FormDialog>
    <FormDialog :open="endpoint !== null" title="Give the storage an address" action="Give it this address" :busy="isBusy('storage/endpoint')" :disabled="!isDomain(endpoint?.trim() ?? '')" :errors="endpointErrors" @update:open="endpoint = null" @submit="saveEndpoint">
      <Field v-slot="{ id: control, invalid }" label="Domain" hint="Point it to this server first: a certificate is made for it. A key is still needed to read or write." :error="endpointErrors.fields.value.domain"><Input :id="control" :model-value="endpoint ?? ''" class="font-mono" placeholder="s3.example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" @update:model-value="endpoint = String($event)" /></Field>
    </FormDialog>
    <OnceDialog v-if="once" title="The new key" note="It reaches no bucket yet: open a bucket and allow it." :rows="once" @close="once = null" />
  </ServerPage>
</template>
