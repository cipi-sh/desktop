<script setup lang="ts">
import { computed, ref } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import { openInBrowser } from "@/ipc/client";

import { ago, count } from "../../lib/format";
import Check from "../../ui/Check.vue";
import CopyText from "../../ui/CopyText.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import Remote from "../../ui/Remote.vue";
import SaveBar from "../../ui/SaveBar.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useEdited } from "../../useEdited";
import { useActions, useFormErrors, useServer, useServerData } from "../../useServer";

interface Signer {
  fingerprint?: string;
  principal?: string;
}
interface Policy {
  verify?: boolean;
  delay_hours?: number;
  delay_default_hours?: number;
  signers?: Signer[];
  signers_ready?: boolean;
  shipped_signers?: Signer[];
  signed_releases?: boolean;
  version?: string;
  installed_sha?: string;
  pending?: { version?: string; sha?: string; first_seen?: number } | null;
  held?: { reason?: string; at?: number } | null;
}

/** How the server updates Cipi itself. Starting an update is the server's own. */
const { server } = useServer();
const policy = useServerData("self-update/policy", (api) => api.get<Policy>("/self-update/policy"));
const { run, isBusy } = useActions();
const errors = useFormErrors(["fingerprint", "delay_hours", "verify"]);
const p = computed(() => policy.data.value ?? {});
/** Some releases are not signed yet, and then nothing can ask for a signature. */
const signed = computed(() => p.value.signed_releases ?? ((p.value.shipped_signers?.length ?? 0) > 0 || (p.value.signers?.length ?? 0) > 0));
const edited = useEdited(() => ({ verify: p.value.verify === true, delay: String(p.value.delay_hours ?? 0) }));
const fingerprint = ref("");
/** The first time, someone has to say that the key is the right one. */
const firstTrust = computed(() => edited.draft.value.verify && !p.value.verify && !p.value.signers_ready);
const DELAYS = [
  ["0", "As soon as it is out"],
  ["6", "6 hours"],
  ["12", "12 hours"],
  ["24", "1 day"],
  ["48", "2 days"],
  ["72", "3 days"],
  ["168", "1 week"],
] as const;
const delays = computed(() => {
  const own = edited.draft.value.delay;
  const known = DELAYS.map(([value, label]) => ({ value: String(value), label: `${label}${Number(value) === p.value.delay_default_hours ? " (recommended)" : ""}` }));
  return known.some((d) => d.value === own) ? known : [...known, { value: own, label: count(Number(own), "hour") }];
});
const changes = computed(() => Number(edited.draft.value.verify !== (p.value.verify === true)) + Number(edited.draft.value.delay !== String(p.value.delay_hours ?? 0)));
const discard = (): void => (edited.discard(), (fingerprint.value = ""), errors.clear());
const save = (): void =>
  void run("self-update/policy", (api) => api.put("/self-update/policy", { verify: edited.draft.value.verify, delay_hours: Number(edited.draft.value.delay), ...(firstTrust.value && fingerprint.value.trim() ? { fingerprint: fingerprint.value.trim() } : {}) }), {
    label: "Change how the server updates",
    done: "Saved. The next nightly update follows it",
    form: errors,
    refresh: ["self-update/policy"],
    after: discard,
  });
</script>

<template>
  <ServerPage title="Updates" :refreshing="policy.refreshing.value" @refresh="policy.refresh()">
    <Remote v-slot="{ data }" :from="policy" what="Update policy" height="280px">
      <Section title="Cipi on this server" description="Every night the server installs the latest Cipi by itself. An update is not started from here: it is the server's own.">
        <Details>
          <DetailRow label="Installed"><span class="font-mono text-[12.5px]">{{ data.version ?? server?.cipi ?? "-" }}</span><span v-if="data.installed_sha" class="ml-3 font-mono text-xs text-faint">{{ data.installed_sha.slice(0, 12) }}</span></DetailRow>
          <DetailRow v-if="data.pending" label="Waiting">
            <Status tone="warn">{{ data.pending.version ? `Cipi ${data.pending.version}` : "A new release" }}, seen {{ ago(data.pending.first_seen) }}</Status>
          </DetailRow>
          <DetailRow v-if="data.held" label="Held back"><Status tone="bad">{{ data.held.reason }}</Status><span class="ml-3 text-muted-foreground">{{ ago(data.held.at) }}</span></DetailRow>
          <DetailRow v-if="data.signers?.length" label="Trusted keys"><span v-for="s in data.signers" :key="s.fingerprint" class="block"><span class="selectable break-all font-mono text-[12.5px]">{{ s.fingerprint }}</span> <span class="text-muted-foreground">{{ s.principal }}</span></span></DetailRow>
          <DetailRow label="Update it now"><CopyText value="sudo cipi self-update --now" label="command" /></DetailRow>
        </Details>
        <template #note>That command, on the server, also installs a release that is waiting. The signature, if asked for, is still checked.</template>
      </Section>
      <Section title="Before a release goes in" description="Two safeguards against a bad release, or a release made by someone who should not have. Both are off until you turn them on.">
        <div class="space-y-5">
          <InfoBanner v-if="errors.message.value" variant="destructive">Refused, nothing changed. {{ errors.message.value }}</InfoBanner>
          <Field v-slot="{ id }" class="max-w-sm" label="Wait" :error="errors.fields.value.delay_hours" hint="Counted from when this server first saw it. A release that changes starts again.">
            <Select :id="id" v-model="edited.draft.value.delay" class="h-9 w-full" aria-label="Wait" :options="delays" />
          </Field>
          <Check v-model="edited.draft.value.verify" label="Install only signed releases" :disabled="!signed && !data.verify" :hint="signed ? 'The release must be signed by a key this server trusts, and be exactly what was downloaded. If not, it stays out and you are notified.' : 'Not available yet: Cipi releases are not signed. Until they are, the wait is the safeguard to use.'" />
          <div v-if="firstTrust" class="space-y-4 border bg-background p-4 text-[13px]">
            <p class="leading-relaxed">You decide which key to trust, once. These came with the installed release. Compare one with <button type="button" class="underline underline-offset-4" @click="openInBrowser('https://cipi.sh/docs/self-update#signers')">the one published on cipi.sh</button>, and paste it.</p>
            <p v-for="s in data.shipped_signers ?? []" :key="s.fingerprint"><CopyText :value="s.fingerprint ?? ''" label="fingerprint" /> <span class="text-muted-foreground">{{ s.principal }}</span></p>
            <Field v-slot="{ id, invalid }" label="The fingerprint you compared" :error="errors.fields.value.fingerprint"><Input :id="id" v-model="fingerprint" class="font-mono" placeholder="SHA256:…" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
          </div>
        </div>
      </Section>
      <SaveBar v-if="changes" :count="changes" noun="change" action="Save" :busy="isBusy('self-update/policy')" :problem="firstTrust && !fingerprint.trim() ? 'Paste the fingerprint you compared' : null" @save="save" @discard="discard" />
    </Remote>
  </ServerPage>
</template>
