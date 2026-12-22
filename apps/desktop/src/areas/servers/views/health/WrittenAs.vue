<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Combobox from "@/components/ui/Combobox.vue";
import Input from "@/components/ui/Input.vue";

import { str } from "../../lib/format";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Section from "../../ui/Section.vue";
import { useActions, useFormErrors, useServer } from "../../useServer";

/** How a notification names the server and writes its time. */
const props = defineProps<{ settings: Record<string, unknown> }>();
const { server } = useServer();
const { run, isBusy } = useActions();
const errors = useFormErrors(["server_name", "timezone"]);

const hostname = computed(() => str(props.settings.hostname));
const name = computed(() => str(props.settings.server_name));
const zone = computed(() => str(props.settings.timezone));
const own = computed(() => str(props.settings.server_timezone) || "UTC");
const OWN = "The server's own";
const known = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["UTC", "Europe/Rome", "Europe/London", "America/New_York"];
const zones = computed(() => [{ value: OWN, label: OWN, sublabel: own.value }, ...[...new Set(["UTC", ...known, ...(zone.value ? [zone.value] : [])])].map((z) => ({ value: z, label: z }))]);

const open = ref(false);
const typedName = ref("");
const typedZone = ref<string | null>("");
function edit(): void {
  errors.clear();
  typedName.value = name.value;
  typedZone.value = zone.value || OWN;
  open.value = true;
}
/** What the app calls it, when it can be a name in a mail subject. */
const local = computed(() => {
  const n = server.value?.name.trim() ?? "";
  return /^[A-Za-z0-9]([A-Za-z0-9 ._-]{0,38}[A-Za-z0-9._-])?$/.test(n) && n !== hostname.value ? n : "";
});
function save(): void {
  const timezone = typedZone.value === OWN ? "" : (typedZone.value ?? "");
  const body: Record<string, unknown> = {};
  if (timezone !== zone.value) body.timezone = timezone || null;
  if (typedName.value.trim() !== name.value) body.server_name = typedName.value.trim() || null;
  if (!Object.keys(body).length) {
    open.value = false;
    return;
  }
  void run("notifications/settings", (api) => api.put("/notifications/settings", body), {
    label: "Save how notifications are written",
    done: "Saved: the next notification is written this way",
    form: errors,
    refresh: ["notifications"],
    accepted: () => (open.value = false),
  });
}
</script>

<template>
  <Section title="How they are written" description="The name and the time every notification carries.">
    <template #actions><Button variant="outline" size="sm" @click="edit">Change</Button></template>
    <Details>
      <DetailRow label="Server" :value="name ? `${name} (${hostname})` : hostname" />
      <DetailRow label="Time zone" :value="zone || `${own}, the server's own`" />
      <DetailRow label="It reads now" :value="str(settings.now)" mono />
    </Details>
  </Section>
  <FormDialog v-model:open="open" title="How notifications are written" action="Save" :busy="isBusy('notifications/settings')" :errors="errors" @submit="save">
    <Field v-slot="{ id, invalid }" label="Name of the server" optional :error="errors.fields.value.server_name">
      <Input :id="id" v-model="typedName" maxlength="40" autocomplete="off" :placeholder="hostname" :aria-invalid="invalid" />
      <p v-if="local && typedName !== local" class="mt-1.5 text-xs text-muted-foreground">Empty means {{ hostname }}. <button type="button" class="text-brand underline-offset-4 hover:underline" @click="typedName = local">Use {{ local }}, its name in this app</button></p>
    </Field>
    <Field v-slot="{ id }" label="Time zone" :hint="`Only for the time written in notifications. The server's clock, cron and logs stay on ${own}.`" :error="errors.fields.value.timezone">
      <Combobox :id="id" v-model="typedZone" :options="zones" aria-label="Time zone" search-placeholder="Europe/Rome" />
    </Field>
  </FormDialog>
</template>
