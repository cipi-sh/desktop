<script setup lang="ts">
import { ArrowLeft, Globe, Plus, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../api";
import { count, size } from "../../lib/format";
import { isDomain } from "../../lib/rules";
import { appOf, isSize, originProblem, quotaOf, SCOPES, scopeLabel, storageEnv, type AccessKey, type BucketKey, type Scope, type Storage } from "../../lib/storage";
import { useAppNames } from "../../useAppNames";
import { useEdited } from "../../useEdited";
import { useActions, useFormErrors, useServer, useServerData } from "../../useServer";
import AppLink from "../../ui/AppLink.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import ListEditor from "../../ui/ListEditor.vue";
import Meter from "../../ui/Meter.vue";
import Remote from "../../ui/Remote.vue";
import SaveBar from "../../ui/SaveBar.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";

/** One bucket: who uses it, how much it keeps and for how long, and who may read it. */
const props = defineProps<{ bucket: string }>();
const { id } = useServer();
const router = useRouter();
const { run, isBusy } = useActions();
const storage = useServerData("storage", (api) => api.get<Storage>("/storage"));
const keys = useServerData("storage/keys", async (api) => (await api.get<{ keys?: AccessKey[] }>("/storage/keys")).keys ?? []);
const appNames = useAppNames();
const b = computed(() => storage.data.value?.buckets?.find((x) => x.name === props.bucket) ?? null);
const path = `/storage/buckets/${segment(props.bucket)}`;
const busyKey = `storage/bucket/${props.bucket}`;
const busy = computed(() => isBusy(busyKey));
const REFRESH = ["storage", "storage/keys"];

const users = computed(() => [...(b.value?.keys ?? [])].sort((x, y) => Number(!appOf(x)) - Number(!appOf(y)) || x.name.localeCompare(y.name)));
const errors = useFormErrors(["scope"]);
const adding = ref<{ kind: "app" | "key"; name: string; scope: Scope } | null>(null);
const free = computed(() => {
  const has = new Set(b.value?.keys?.map((k) => k.name) ?? []);
  return { app: appNames.value.filter((a) => !has.has(`app-${a}`)), key: (keys.data.value ?? []).map((k) => k.name).filter((k) => !has.has(k)) };
});
const open = (kind: "app" | "key"): void => {
  errors.clear();
  adding.value = { kind, name: free.value[kind][0] ?? "", scope: "read-write" };
};
const allow = (): void => {
  const a = adding.value;
  if (!a) return;
  void run(busyKey, (api) => api.put(`${path}/${a.kind === "app" ? "apps" : "keys"}/${segment(a.name)}`, { scope: a.scope }), {
    label: `Let ${a.name} use ${props.bucket}`,
    done: a.kind === "app" ? `${a.name} may use ${props.bucket}. Its .env has the lines` : `${a.name} may use ${props.bucket}`,
    form: errors,
    refresh: REFRESH,
    accepted: () => (adding.value = null),
  });
};
const changeScope = (key: BucketKey, scope: Scope): void => {
  const app = appOf(key);
  void run(busyKey, (api) => api.put(`${path}/${app ? "apps" : "keys"}/${segment(app ?? key.name)}`, { scope }), { label: `Change what ${app ?? key.name} may do`, done: `${app ?? key.name}: ${scopeLabel(scope).toLowerCase()}`, refresh: REFRESH });
};
const takeAway = (key: BucketKey): void => {
  const app = appOf(key);
  void run(busyKey, (api) => api.delete(`${path}/${app ? "apps" : "keys"}/${segment(app ?? key.name)}`), {
    label: `Take ${props.bucket} away from ${app ?? key.name}`,
    confirm: {
      title: `Take ${props.bucket} away from ${app ?? key.name}?`,
      body: app ? "Its key for this bucket is deleted, so the app gets errors where it uses it. Its .env lines stay until you remove them." : "Whatever uses this key is refused here from now on. Its other buckets are untouched.",
      action: "Take away",
    },
    done: `${app ?? key.name} no longer reaches ${props.bucket}`,
    refresh: REFRESH,
  });
};

const limits = useEdited(() => ({
  quota: quotaOf(b.value?.quota?.bytes),
  objects: b.value?.quota?.objects ? String(b.value.quota.objects) : "",
  expire: b.value?.lifecycle?.expire_days ? String(b.value.lifecycle.expire_days) : "",
  prefix: b.value?.lifecycle?.expire_prefix ?? "",
  abort: b.value?.lifecycle?.abort_days ? String(b.value.lifecycle.abort_days) : "",
  origins: b.value?.cors ?? [],
}));
const problem = computed(() => {
  const d = limits.draft.value;
  const quota = d.quota.trim().toUpperCase();
  if (quota && !isSize(quota)) return "The size is written as 500M, 50G or 1T";
  if (d.prefix.trim() && !/^[A-Za-z0-9._/][A-Za-z0-9._/-]{0,199}$/.test(d.prefix.trim())) return "The start of a name holds letters, digits, dots, dashes and slashes";
  return null;
});
function save(): void {
  const d = limits.draft.value;
  const had = b.value;
  void run(
    busyKey,
    async (api) => {
      const quota = d.quota.trim().toUpperCase();
      if (quota !== quotaOf(had?.quota?.bytes) || d.objects.trim() !== String(had?.quota?.objects ?? "")) await api.put(`${path}/quota`, { quota: quota || "none", max_objects: d.objects.trim() || "none" });
      const kept = [String(had?.lifecycle?.expire_days ?? ""), had?.lifecycle?.expire_prefix ?? "", String(had?.lifecycle?.abort_days ?? "")];
      if (JSON.stringify(kept) !== JSON.stringify([d.expire, d.prefix, d.abort])) {
        if (Number(d.expire) || Number(d.abort)) {
          await api.put(`${path}/lifecycle`, { ...(Number(d.expire) ? { expire_days: Number(d.expire), ...(d.prefix.trim() ? { prefix: d.prefix.trim() } : {}) } : {}), ...(Number(d.abort) ? { abort_days: Number(d.abort) } : {}) });
        } else await api.delete(`${path}/lifecycle`);
      }
      if (JSON.stringify(had?.cors ?? []) !== JSON.stringify(d.origins)) await (d.origins.length ? api.put(`${path}/cors`, { origins: d.origins }) : api.delete(`${path}/cors`));
      return {};
    },
    { label: `Save ${props.bucket}`, done: `${props.bucket} saved`, refresh: REFRESH },
  );
}

const publicErrors = useFormErrors(["domain"]);
const domain = ref<string | null>(null);
const makePublic = (): void => {
  const at = domain.value?.trim().toLowerCase() ?? "";
  void run(busyKey, (api) => api.put(`${path}/public`, { domain: at }), { label: `Make ${props.bucket} public at ${at}`, form: publicErrors, refresh: REFRESH, accepted: () => (domain.value = null) });
};
const makePrivate = (): void =>
  void run(busyKey, (api) => api.delete(`${path}/public`), { label: `Make ${props.bucket} private`, confirm: { title: `Make ${props.bucket} private?`, body: `${b.value?.domain} stops answering, so links to its objects break.`, action: "Make private" }, done: `${props.bucket} is private`, refresh: REFRESH });
const remove = (): void =>
  void run(busyKey, (api) => api.delete(path), {
    label: `Delete the bucket ${props.bucket}`,
    confirm: { title: `Delete the bucket ${props.bucket}?`, body: "What its apps and keys may do on it goes too.", action: "Delete bucket", icon: Trash2 },
    done: `${props.bucket} deleted`,
    refresh: REFRESH,
    accepted: () => void router.push(`/servers/${id}/storage`),
  });
</script>

<template>
  <ServerPage :title="bucket" :refreshing="storage.refreshing.value" @refresh="storage.refresh()">
    <RouterLink :to="`/servers/${id}/storage`" class="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft class="size-4" aria-hidden="true" /> All buckets</RouterLink>
    <Remote v-slot="{ data }" :from="storage" :what="`The bucket ${bucket}`" height="320px">
      <p v-if="!b" class="border bg-card px-5 py-10 text-center text-[13px] text-muted-foreground">There is no bucket called {{ bucket }} on this server.</p>
      <template v-else>
        <Section title="Bucket">
          <template #actions><Button variant="ghost" size="sm" :disabled="busy || b.objects > 0" :title="b.objects > 0 ? 'Empty it first, with any S3 client' : undefined" @click="remove"><Trash2 /> Delete</Button></template>
          <Details>
            <DetailRow label="Holds"><span class="flex items-center gap-3 whitespace-nowrap">{{ size(b.bytes) }}{{ b.quota?.bytes ? ` of ${size(b.quota.bytes)}` : "" }} in {{ count(b.objects, "object") }}<span v-if="b.quota?.bytes" class="w-32"><Meter :percent="(b.bytes / b.quota.bytes) * 100" label="Quota" /></span></span></DetailRow>
            <DetailRow v-if="b.unfinished_uploads" label="Left half-done" :value="count(b.unfinished_uploads, 'upload')" />
            <DetailRow label="Read by">
              <Status :tone="b.public ? 'warn' : 'ok'">{{ b.public ? "Anyone who knows an object's name" : "Its apps and keys only" }}</Status>
              <CopyText v-if="b.public && b.domain" class="ml-3" :value="`https://${b.domain}/`" label="address" />
              <template #action>
                <Button v-if="b.public" variant="ghost" size="sm" :disabled="busy" @click="makePrivate">Make private</Button>
                <Button v-else variant="ghost" size="sm" :disabled="busy" @click="(publicErrors.clear(), (domain = ''))"><Globe /> Make public</Button>
              </template>
            </DetailRow>
            <DetailRow label="For a Laravel app"><CopyText :value="storageEnv(data, b.name)" label=".env lines" block /></DetailRow>
          </Details>
        </Section>
        <Section title="Who may use it" description="Each app has a key of its own for this bucket, written in its .env. A key is for what is not an app of this server." :count="users.length" flush>
          <template #actions>
            <Button variant="outline" size="sm" :disabled="!free.key.length" :title="free.key.length ? undefined : 'Create a key in Storage first'" @click="open('key')"><Plus /> Allow a key</Button>
            <Button variant="outline" size="sm" :disabled="!free.app.length" @click="open('app')"><Plus /> Link an app</Button>
          </template>
          <DataTable
            label="Who may use the bucket"
            :rows="users"
            :row-key="(k) => k.name"
            empty="Nobody yet. Link the app that uses it."
            :columns="[
              { key: 'name', label: 'App or key' },
              { key: 'scope', label: 'May' },
              { key: 'actions', label: '', align: 'right', class: 'w-32' },
            ]"
          >
            <template #name="{ row }">
              <AppLink v-if="appOf(row)" :app="appOf(row) ?? ''" /><span v-else class="font-medium">{{ row.name }}</span>
              <span class="ml-2 text-xs text-muted-foreground">{{ appOf(row) ? "app" : "key" }}</span>
            </template>
            <template #scope="{ row }"><Select :model-value="row.scope as Scope" :disabled="busy" :aria-label="`What ${row.name} may do`" :options="appOf(row) ? SCOPES.filter((s) => s.value !== 'full') : SCOPES" @update:model-value="changeScope(row, $event)" /></template>
            <template #actions="{ row }"><Button variant="ghost" size="sm" :disabled="busy" @click="takeAway(row)">Take away</Button></template>
          </DataTable>
        </Section>
        <Section title="Limits" description="Empty means no limit.">
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field v-slot="{ id: control }" label="Holds at most" hint="Such as 500M, 50G or 1T. Past it, uploads are refused."><Input :id="control" v-model="limits.draft.value.quota" class="font-mono" placeholder="50G" /></Field>
            <Field v-slot="{ id: control }" label="Objects, at most"><Input :id="control" v-model="limits.draft.value.objects" type="number" min="1" class="font-mono" placeholder="No limit" /></Field>
            <Field v-slot="{ id: control }" label="Clean up half-done uploads after" hint="In days."><Input :id="control" v-model="limits.draft.value.abort" type="number" min="1" class="font-mono" placeholder="Never" /></Field>
            <Field v-slot="{ id: control }" label="Delete objects after" hint="In days, by itself. They do not come back."><Input :id="control" v-model="limits.draft.value.expire" type="number" min="1" class="font-mono" placeholder="Never" /></Field>
            <Field v-slot="{ id: control }" label="Only those that start with" hint="Empty: every object of the bucket."><Input :id="control" v-model="limits.draft.value.prefix" class="font-mono" placeholder="tmp/" :disabled="!limits.draft.value.expire" /></Field>
          </div>
        </Section>
        <Section title="Other sites" description="The sites whose pages may read from this bucket and upload to it straight from the browser (CORS).">
          <ListEditor v-model="limits.draft.value.origins" label="Site" placeholder="https://app.example.com" empty="None." :check="originProblem" />
        </Section>
        <SaveBar :count="limits.dirty.value ? 1 : 0" what="limits and other sites" :problem="problem" action="Save" :busy="busy" @save="save" @discard="limits.discard()" />
      </template>
    </Remote>

    <FormDialog :open="adding !== null" :title="adding?.kind === 'app' ? 'Link an app' : 'Allow a key'" :action="adding?.kind === 'app' ? 'Link app' : 'Allow key'" :busy="busy" :disabled="!adding?.name" :errors="errors" @update:open="adding = null" @submit="allow">
      <template v-if="adding">
        <Field v-slot="{ id: control }" :label="adding.kind === 'app' ? 'App' : 'Key'" :hint="adding.kind === 'app' ? 'Its .env gets the lines that Laravel reads for its s3 disk.' : undefined"><Select :id="control" v-model="adding.name" class="h-9 w-full" :aria-label="adding.kind === 'app' ? 'App' : 'Key'" :options="free[adding.kind].map((n) => ({ value: n, label: n }))" /></Field>
        <div>
          <p class="mb-1.5 text-[13px] font-medium">May</p>
          <SegmentedControl v-model="adding.scope" variant="plain" size="md" aria-label="What it may do" :options="(adding.kind === 'app' ? SCOPES.filter((s) => s.value !== 'full') : SCOPES).map((s) => ({ value: s.value, label: s.value === 'full' ? 'Everything' : s.label }))" />
        </div>
      </template>
    </FormDialog>
    <FormDialog :open="domain !== null" :title="`Make ${bucket} public`" action="Make public" :busy="busy" :disabled="!isDomain(domain?.trim() ?? '')" :errors="publicErrors" @update:open="domain = null" @submit="makePublic">
      <Field v-slot="{ id: control, invalid }" label="Domain" hint="Point it to this server first: a certificate is made for it." :error="publicErrors.fields.value.domain"><Input :id="control" :model-value="domain ?? ''" class="font-mono" placeholder="media.example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" @update:model-value="domain = String($event)" /></Field>
      <p class="text-[13px] leading-relaxed text-muted-foreground">Everyone who knows the name of an object can read it at this address. Writing still needs a key.</p>
    </FormDialog>
  </ServerPage>
</template>
