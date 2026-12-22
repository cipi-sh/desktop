<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import Check from "../../../../ui/Check.vue";
import CopyText from "../../../../ui/CopyText.vue";
import DataTable from "../../../../ui/DataTable.vue";
import Field from "../../../../ui/Field.vue";
import Status from "../../../../ui/Status.vue";
import Kept from "./Kept.vue";
import { domainProblem, type AppAws } from "./read";
import { useAws } from "./useAws";

const props = defineProps<{ aws: AppAws; suggested: string }>();
const { name, busy, set, unset } = useAws();
const mail = computed(() => props.aws.mail ?? null);

const domain = ref("");
const force = ref(false);
const tried = ref(false);
watch(() => mail.value?.domain, (now) => (domain.value = now ?? props.suggested), { immediate: true });
const typed = computed(() => domain.value.trim().toLowerCase());
async function turnOn(): Promise<void> {
  tried.value = true;
  if (domainProblem(typed.value)) return;
  if (await set("mail", { domain: typed.value, ...(force.value ? { force: true } : {}) }, `Send the mail of ${name} through SES`, "Its mail goes through SES")) force.value = false;
}
const turnOff = (): Promise<boolean> =>
  unset("mail", `Stop sending the mail of ${name} through SES`, "Its earlier mail settings are back", {
    title: `Stop sending the mail of ${name} through SES?`,
    body: "Its earlier mail settings come back. The domain stays verified at SES.",
    action: "Turn it off",
    calm: true,
  });
const COLUMNS = [
  { key: "type", label: "Type", mono: true },
  { key: "name", label: "Name", mono: true },
  { key: "value", label: "Value", mono: true },
];
</script>

<template>
  <template v-if="mail?.attached">
    <p class="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
      <CopyText :value="mail.domain ?? ''" label="the domain" />
      <Status v-if="mail.verified" tone="ok">Verified</Status>
      <span v-if="mail.dkim_status" class="text-muted-foreground">DKIM {{ mail.dkim_status.toLowerCase() }}</span>
      <span v-if="mail.max_24h" class="text-muted-foreground">Up to {{ mail.max_24h.toLocaleString("en-US") }} messages a day</span>
    </p>
    <div v-if="!mail.verified && mail.records?.length" class="space-y-2">
      <p class="text-[13px]">Add these records where the domain's DNS is. SES then verifies it by itself.</p>
      <div class="border">
        <DataTable :rows="mail.records" :columns="COLUMNS" :row-key="(r) => `${r.type}${r.name}`" label="DNS records">
          <template #type="{ row }">{{ row.type ?? "CNAME" }}</template>
          <template #name="{ row }"><CopyText :value="row.name ?? ''" label="the name" /></template>
          <template #value="{ row }"><CopyText :value="row.value ?? ''" label="the value" /></template>
        </DataTable>
      </div>
    </div>
    <InfoBanner v-if="mail.sandbox" variant="warning">The AWS account is in the sandbox of SES, so mail only reaches addresses verified there. Ask AWS for production access, in the SES console of {{ aws.region ?? "its region" }}.</InfoBanner>
    <Button variant="outline" size="sm" :disabled="busy()" @click="turnOff">Turn it off</Button>
  </template>
  <form v-else class="max-w-[520px] space-y-4" @submit.prevent="turnOn">
    <Field v-slot="{ id, invalid }" label="The domain it sends from" hint="Its earlier mail settings come back when this is turned off." :error="tried ? domainProblem(typed) : null">
      <Input :id="id" v-model="domain" class="font-mono" placeholder="example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" />
    </Field>
    <Check v-model="force" label="Replace AWS keys the app already has" hint="Without this, an app with keys of its own is left alone." />
    <Button type="submit" variant="outline" size="sm" :disabled="busy()">{{ mail ? "Turn it on again" : "Send its mail through SES" }}</Button>
    <Kept v-if="mail" service="mail">SES still knows {{ mail.domain }}.</Kept>
  </form>
</template>
