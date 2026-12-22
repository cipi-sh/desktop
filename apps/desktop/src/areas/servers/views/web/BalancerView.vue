<script setup lang="ts">
import { ArrowLeft, HeartPulse, Trash2, Wrench } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { segment } from "../../api";
import { changedParts, configOf, type Balancer, type Config } from "../../lib/balancer";
import { ago } from "../../lib/format";
import { useIntervalFn } from "../../lib/interval";
import { domainProblem, isDomain, networkProblem } from "../../lib/rules";
import Check from "../../ui/Check.vue";
import CopyText from "../../ui/CopyText.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import ListEditor from "../../ui/ListEditor.vue";
import Remote from "../../ui/Remote.vue";
import SaveBar from "../../ui/SaveBar.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../useServer";
import BalancerAnswers from "./balancers/BalancerAnswers.vue";
import BalancerBackends from "./balancers/BalancerBackends.vue";
import BalancerOptions from "./balancers/BalancerOptions.vue";
import BalancerRoutes from "./balancers/BalancerRoutes.vue";
import BalancerSharing from "./balancers/BalancerSharing.vue";

/** One balancer: its servers as they are now, and everything that can be
 *  changed, sent together: nginx is tested first, so a refusal changes nothing. */
const props = defineProps<{ balancer: string }>();
const { id } = useServer();
const router = useRouter();
const { run, isBusy } = useActions();
const key = `balancers/${props.balancer}`;
const path = `/balancers/${segment(props.balancer)}`;
const balancer = useServerData(key, (api) => api.get<Balancer>(path));
const busy = computed(() => isBusy(key));

const draft = ref<Config | null>(null);
const source = computed(() => (balancer.data.value ? configOf(balancer.data.value) : null));
const changed = computed(() => (draft.value && source.value ? changedParts(draft.value, source.value) : []));
const reset = (): void => {
  draft.value = source.value ? configOf(balancer.data.value as Balancer) : null;
};
watch(
  source,
  (now, before) => {
    if (now && (!draft.value || !before || !changedParts(draft.value, before).length)) reset();
  },
  { immediate: true },
);
useIntervalFn(() => !changed.value.length && void balancer.refresh(), 15_000);

const apply = (): void => {
  const body = Object.fromEntries(changed.value.map((k) => [k, draft.value?.[k]]));
  void run(key, (api) => api.put(path, { config: body }), {
    label: `Apply the changes to ${props.balancer}`,
    refresh: [key, "balancers"],
    after: reset,
  });
};
const check = (): void => void run(key, (api) => api.post(`${path}/check`), { label: `Check the servers of ${props.balancer}`, done: "Checked", refresh: [key, "balancers"] });
function maintenance(b: Balancer): void {
  const on = !b.maintenance;
  void run(key, (api) => api.put(`${path}/maintenance`, { enabled: on }), {
    label: on ? `Put ${b.name} in maintenance` : `End the maintenance of ${b.name}`,
    confirm: on
      ? { title: `Put ${b.name} in maintenance?`, body: "Every visitor gets a page saying that the site will be back soon, and search engines are told to come later (503).", action: "Start maintenance", icon: Wrench }
      : undefined,
    done: on ? "In maintenance" : "The site answers again",
    refresh: [key, "balancers"],
  });
}
const remove = (b: Balancer): void =>
  void run(key, (api) => api.delete(path), {
    label: `Delete the balancer ${b.name}`,
    confirm: { title: `Delete the balancer ${b.name}?`, body: `${b.mode === "http" ? b.domain : `Port ${b.port}`} stops answering here. The servers behind it are not touched.`, action: "Delete balancer", icon: Trash2, name: b.name },
    refresh: ["balancers"],
    accepted: () => void router.push(`/servers/${id}/balancers`),
  });

const errors = useFormErrors(["domain"]);
const renaming = ref(false);
const typed = ref("");
function rename(b: Balancer): void {
  errors.clear();
  typed.value = b.domain ?? "";
  renaming.value = true;
}
const saveDomain = (): void =>
  void run(key, (api) => api.put(`${path}/domain`, { domain: typed.value.trim().toLowerCase() }), { label: `Change the domain of ${props.balancer}`, form: errors, refresh: [key, "balancers"], accepted: () => (renaming.value = false) });
const forceHttps = ref(true);
const certificate = (): void => void run(key, (api) => api.post(`${path}/ssl`, { force_https: forceHttps.value ? "on" : "off" }), { label: `Get a certificate for ${props.balancer}`, refresh: [key, "balancers"] });
</script>

<template>
  <ServerPage :title="balancer.data.value ? balancer.data.value.name : props.balancer" :refreshing="balancer.refreshing.value" @refresh="balancer.refresh()">
    <RouterLink :to="`/servers/${id}/balancers`" class="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft class="size-4" aria-hidden="true" /> All balancers</RouterLink>
    <Remote v-slot="{ data: b }" :from="balancer" :what="`The balancer ${props.balancer}`" height="360px">
      <InfoBanner v-if="b.maintenance" variant="warning">In maintenance: every request gets the maintenance page (503).</InfoBanner>
      <InfoBanner v-if="b.failsafe" variant="destructive">Every server fails its check, so none is left out and the site answers as it can. Is the path of the check right?</InfoBanner>
      <Section :title="b.mode === 'http' ? 'Website' : 'TCP port'">
        <template #actions>
          <Button variant="outline" size="sm" :disabled="busy" @click="check"><HeartPulse /> Check now</Button>
          <Button v-if="b.mode === 'http'" variant="outline" size="sm" :disabled="busy" @click="maintenance(b)"><Wrench /> {{ b.maintenance ? "End maintenance" : "Maintenance" }}</Button>
          <Button variant="ghost" size="sm" :disabled="busy" @click="remove(b)"><Trash2 /> Delete</Button>
        </template>
        <Details>
          <template v-if="b.mode === 'http'">
            <DetailRow label="Domain" :value="b.domain" copy>
              <template #action><Button variant="outline" size="sm" :disabled="busy || changed.length > 0" @click="rename(b)">Change</Button></template>
            </DetailRow>
            <DetailRow label="Certificate">
              <Status v-if="b.tls" tone="ok">Installed{{ b.force_https ? ", http is sent to https" : "" }}</Status>
              <span v-else class="flex flex-wrap items-center gap-3"><Status tone="warn">None</Status><Check v-model="forceHttps" label="Send http to https" /></span>
              <template v-if="!b.tls" #action><Button variant="outline" size="sm" :disabled="busy" @click="certificate">Get a certificate</Button></template>
            </DetailRow>
          </template>
          <DetailRow v-else label="Port" :value="b.port" mono />
          <DetailRow label="Created" :value="b.created_at ? ago(b.created_at) : null" />
          <DetailRow v-if="b.trust_command" label="On each server" hint="So that it sees the visitor's address and not this server's"><CopyText :value="`sudo ${b.trust_command}`" label="command" block /></DetailRow>
        </Details>
      </Section>
      <template v-if="draft">
        <BalancerBackends v-model="draft" :live="b" :busy="busy" :base="path" :cache="key" />
        <BalancerSharing v-model="draft" :mode="b.mode" />
        <BalancerRoutes v-if="b.mode === 'http'" v-model="draft" />
        <Section v-if="b.mode === 'http'" title="Other domains" description="The same site under other names.">
          <ListEditor :model-value="draft.aliases ?? []" label="Domains" placeholder="example.com" empty="None" lower :check="domainProblem" @update:model-value="draft = { ...draft, aliases: $event }" />
        </Section>
        <Section v-else title="Who may connect" description="Without an address, everyone the firewall lets in.">
          <div class="space-y-4">
            <ListEditor :model-value="draft.allow ?? []" label="Addresses and networks" placeholder="10.0.0.0/24" empty="Everyone" :check="networkProblem" @update:model-value="draft = { ...draft, allow: $event }" />
            <Check :model-value="draft.proxy_protocol === true" label="Hand the client's address on" hint="With the PROXY protocol, which the servers behind must expect." @update:model-value="draft = { ...draft, proxy_protocol: $event }" />
          </div>
        </Section>
        <BalancerOptions v-model="draft" :mode="b.mode" />
        <BalancerAnswers v-if="b.mode === 'http'" :base="path" :cache="key" />
        <SaveBar :count="changed.length" action="Apply" :busy="busy" @save="apply" @discard="reset" />
      </template>
    </Remote>
    <FormDialog v-model:open="renaming" :title="`Domain of ${props.balancer}`" action="Change domain" :busy="busy" :errors="errors" :disabled="!isDomain(typed.trim()) || typed.trim() === balancer.data.value?.domain" @submit="saveDomain">
      <Field v-slot="{ id: control, invalid }" label="Domain" hint="Point its DNS at this server first. Its certificate is asked for again; the other domains stay." :error="errors.fields.value.domain"><Input :id="control" v-model="typed" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    </FormDialog>
  </ServerPage>
</template>
