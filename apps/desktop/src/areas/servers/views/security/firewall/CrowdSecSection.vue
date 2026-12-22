<script setup lang="ts">
import { Download, Power } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import type { CrowdSec } from "../../../lib/firewall";
import { sizeMb } from "../../../lib/format";
import { networkProblem } from "../../../lib/rules";
import Check from "../../../ui/Check.vue";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import ListEditor from "../../../ui/ListEditor.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors } from "../../../useServer";

const props = defineProps<{ crowdsec: CrowdSec }>();
const { run, isBusy } = useActions();
const REFRESH = ["firewall"];
/** A server that tells how to come back after a ban also lets the rescue be left off. */
const choosesRescue = computed(() => props.crowdsec.rescue_off !== undefined && props.crowdsec.recovery !== undefined);
const ways = computed(() => (props.crowdsec.recovery ?? []).map((r) => r.detail).filter(Boolean));

const errors = useFormErrors();
const asking = ref<"enable" | "rescue-off" | null>(null);
const withRescue = ref(true);
const consoleAccess = ref(false);
/** Without the rescue, the server wants another way back after a ban. */
const wayBack = computed(() => ways.value.length > 0 || consoleAccess.value);
function ask(what: "enable" | "rescue-off"): void {
  errors.clear();
  withRescue.value = what === "enable";
  consoleAccess.value = false;
  asking.value = what;
}
function submit(): void {
  const console = !ways.value.length && consoleAccess.value ? { console_access: true } : {};
  if (asking.value === "enable") {
    void run("crowdsec", (api) => api.post("/firewall/crowdsec/enable", withRescue.value ? {} : { rescue: false, ...console }), { label: "Install CrowdSec", form: errors, refresh: REFRESH, accepted: () => (asking.value = null) });
  } else {
    void run("crowdsec", (api) => api.post("/firewall/crowdsec/rescue", { enabled: false, ...console }), { label: "Turn the rescue link off", done: "The rescue link is off, and the one in earlier mails no longer works", form: errors, refresh: REFRESH, accepted: () => (asking.value = null) });
  }
}
const rescueOn = (): void =>
  void run("crowdsec", (api) => api.post("/firewall/crowdsec/rescue", { enabled: true }), {
    label: "Turn the rescue link on",
    confirm: { title: "Turn the rescue link on?", body: "It opens a port between 47000 and 47999, and mails a new one-time link to the notification address of the server.", action: "Turn on", calm: true },
    done: "The rescue link is on, and on its way by mail",
    refresh: REFRESH,
  });
const disable = (): void =>
  void run("crowdsec", (api) => api.post("/firewall/crowdsec/disable"), {
    label: "Remove CrowdSec",
    confirm: { title: "Remove CrowdSec?", body: "Its bans are lifted and its packages are removed. fail2ban keeps watching the SSH logins.", action: "Remove CrowdSec", icon: Power },
    refresh: REFRESH,
  });
function setAllowed(next: string[]): void {
  const had = props.crowdsec.allowlist ?? [];
  const added = next.filter((a) => !had.includes(a));
  const removed = had.filter((a) => !next.includes(a));
  void run(
    "crowdsec",
    async (api) => {
      for (const address of added) await api.post("/firewall/crowdsec/allowlist", { address });
      for (const address of removed) await api.delete("/firewall/crowdsec/allowlist", { body: { address } });
      return {};
    },
    { label: "Change who is never banned", done: added.length ? `${added.join(", ")} is never banned` : `${removed.join(", ")} can be banned again`, refresh: REFRESH },
  );
}
</script>

<template>
  <Section title="CrowdSec" description="Optional, beside fail2ban. It reads the logs of SSH and nginx, and bans what it recognises, by itself or from the lists its community shares.">
    <template #actions>
      <Button v-if="!crowdsec.installed" variant="outline" size="sm" :disabled="!!crowdsec.enable_blockers?.length || isBusy('crowdsec')" @click="ask('enable')"><Download /> Install CrowdSec</Button>
      <Button v-else variant="outline" size="sm" :disabled="isBusy('crowdsec')" @click="disable"><Power /> Remove</Button>
    </template>
    <template v-if="!crowdsec.installed">
      <Status tone="idle">Not installed</Status>
      <InfoBanner v-if="crowdsec.enable_blockers?.length" class="mt-3" variant="warning">This server cannot take it now: {{ crowdsec.enable_blockers.join(". ") }}</InfoBanner>
    </template>
    <div v-else class="space-y-5">
      <InfoBanner v-if="crowdsec.running && crowdsec.bouncer !== 'running'" variant="destructive">CrowdSec is running but its bouncer is not, so its bans are not applied. Restart crowdsec-firewall-bouncer from Services.</InfoBanner>
      <Details>
        <DetailRow label="State"><Status :tone="crowdsec.running ? 'ok' : 'bad'">{{ crowdsec.running ? "Running" : "Stopped" }}</Status></DetailRow>
        <DetailRow label="Bouncer" hint="What applies the bans" :value="`${crowdsec.bouncer ?? '-'}${crowdsec.mode ? `, with ${crowdsec.mode}` : ''}`" />
        <DetailRow label="Rescue link" hint="Mailed once, it lifts a ban on whoever opens it">
          <template v-if="crowdsec.rescue_off"
            >Off. After a ban, the way back is {{ ways.length ? ways.join("; ") : crowdsec.rescue_console_access ? "the console of the provider" : "not known: allow your own address below" }}</template
          >
          <span v-else class="flex flex-wrap items-center gap-x-1.5">{{ crowdsec.rescue === "listening" ? "On" : (crowdsec.rescue ?? "-") }}{{ crowdsec.rescue_port ? `, port ${crowdsec.rescue_port}` : "" }}. A new one, on the server only: <CopyText value="sudo cipi crowdsec rescue token" label="command" /></span>
          <template v-if="choosesRescue" #action>
            <Button v-if="crowdsec.rescue_off" variant="ghost" size="sm" :disabled="isBusy('crowdsec')" @click="rescueOn">Turn on</Button>
            <Button v-else variant="ghost" size="sm" :disabled="isBusy('crowdsec')" @click="ask('rescue-off')">Turn off</Button>
          </template>
        </DetailRow>
      </Details>
      <ListEditor
        :model-value="crowdsec.allowlist ?? []"
        label="Never banned"
        hint="Besides private networks, Let's Encrypt and the webhooks of GitHub, GitLab and Bitbucket. Put your office here."
        placeholder="203.0.113.0/24"
        empty="No address of yours yet."
        :check="networkProblem"
        :disabled="isBusy('crowdsec')"
        @update:model-value="setAllowed"
      />
    </div>
  </Section>

  <FormDialog
    :open="asking !== null"
    :title="asking === 'enable' ? 'Install CrowdSec' : 'Turn the rescue link off'"
    :action="asking === 'enable' ? 'Install CrowdSec' : 'Turn off'"
    :busy="isBusy('crowdsec')"
    :disabled="!withRescue && !wayBack"
    :errors="errors"
    @update:open="asking = null"
    @submit="submit"
  >
    <p v-if="asking === 'enable'" class="text-[13px] leading-relaxed text-muted-foreground">
      It takes a few minutes and about {{ sizeMb(crowdsec.ram_required_mb) }} of memory ({{ sizeMb(crowdsec.ram_available_mb) }} are free). Private networks and the address of this app are never banned.
    </p>
    <p v-else class="text-[13px] leading-relaxed text-muted-foreground">Its port closes, and the link in earlier mails stops working.</p>
    <Check v-if="asking === 'enable' && choosesRescue" v-model="withRescue" label="With a rescue link" hint="Sent to the notification address of the server. It lifts a ban on whoever opens it, and needs a port of its own." />
    <template v-if="!withRescue">
      <InfoBanner v-if="ways.length">After a ban you can still come back this way: {{ ways.join("; ") }}</InfoBanner>
      <Check v-else v-model="consoleAccess" label="I can reach the console of the provider" hint="A ban drops everything from an address. Without the rescue link, this is the way back in." />
    </template>
  </FormDialog>
</template>
