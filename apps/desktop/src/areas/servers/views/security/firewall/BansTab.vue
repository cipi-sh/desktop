<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { bansOf, type Ban, type Firewall } from "../../../lib/firewall";
import { count, duration } from "../../../lib/format";
import DataTable from "../../../ui/DataTable.vue";
import Field from "../../../ui/Field.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors } from "../../../useServer";
import { useEdited } from "../../../useEdited";
import CrowdSecSection from "./CrowdSecSection.vue";

const props = defineProps<{ firewall: Firewall }>();
const { run, isBusy } = useActions();
const bans = computed(() => bansOf(props.firewall));
const f2b = computed(() => props.firewall.fail2ban ?? { installed: false, running: false });
const filter = ref("");
const shown = computed(() => bans.value.filter((b) => b.ip.includes(filter.value.trim())));

const lift = (ban: Ban, source?: Ban["sources"][number]): void =>
  void run("firewall/bans", (api) => api.delete("/firewall/bans", { body: { ip: ban.ip, ...(source ? { from: source.from } : {}) } }), {
    label: `Lift the ban of ${ban.ip}`,
    confirm: { title: source ? `Lift one ban of ${ban.ip}?` : `Lift the ban of ${ban.ip}?`, body: source ? `Only the one for "${source.label.toLowerCase()}". Its other bans stay.` : "It may connect again at once. If it misbehaves again, it starts with a short ban.", action: "Lift ban", calm: true },
    done: source ? "Ban lifted" : `${ban.ip} may connect again`,
    refresh: ["firewall"],
  });

const errors = useFormErrors(["attempts"]);
const attempts = useEdited(() => String(f2b.value.attempts_custom ?? f2b.value.attempts ?? ""));
const save = (value: number | null): void =>
  void run("firewall/attempts", (api) => api.put("/firewall/attempts", { attempts: value }), { label: "Change the failed logins before a ban", done: value === null ? "Back to the default" : `A ban after ${count(value, "failed login")}`, form: errors, refresh: ["firewall"] });
const valid = computed(() => /^\d{1,3}$/.test(attempts.draft.value) && Number(attempts.draft.value) >= 1 && Number(attempts.draft.value) <= 100);
</script>

<template>
  <InfoBanner v-if="f2b.installed && !f2b.running" variant="destructive">fail2ban is stopped, so nobody is being banned. Start it from Services.</InfoBanner>
  <Section title="Banned now" description="Kept out for a while: after failed SSH logins, for a week when it happens again and again, or because CrowdSec knows them." :count="bans.length" flush>
    <template v-if="bans.length > 8" #actions><Input v-model="filter" class="h-8 w-56 font-mono text-[13px]" placeholder="Find an address" aria-label="Find an address" /></template>
    <DataTable
      label="Banned addresses"
      :rows="shown"
      :row-key="(b) => b.ip"
      :empty="bans.length ? 'No banned address matches.' : 'Nobody is banned right now.'"
      :columns="[
        { key: 'ip', label: 'Address', mono: true },
        { key: 'why', label: 'Why' },
        { key: 'actions', label: '', align: 'right', class: 'w-32' },
      ]"
    >
      <template #why="{ row }">
        <span v-for="s in row.sources" :key="s.label" class="block">{{ s.label }}<span v-if="s.left" class="text-muted-foreground">, {{ s.left }}</span></span>
        <span v-if="row.reason" class="block font-mono text-xs text-muted-foreground">{{ row.reason }}</span>
      </template>
      <template #actions="{ row }">
        <RowMenu
          v-if="row.oneByOne && row.sources.length > 1"
          :name="row.ip"
          :busy="isBusy('firewall/bans')"
          :actions="[{ label: 'Lift every ban', run: () => lift(row) }, ...row.sources.map((s) => ({ label: `Lift only: ${s.label.toLowerCase()}`, run: () => lift(row, s) }))]"
        />
        <Button v-else variant="ghost" size="sm" :disabled="isBusy('firewall/bans')" @click="lift(row)">Lift ban</Button>
      </template>
    </DataTable>
  </Section>
  <Section title="SSH logins" flush>
    <template #description>How many may fail{{ f2b.findtime ? ` within ${duration(f2b.findtime)}` : "" }} before fail2ban bans the address{{ f2b.bantime ? ` for ${duration(f2b.bantime)}, longer when it comes back` : "" }}.</template>
    <template #actions><Status :tone="f2b.running ? 'ok' : f2b.installed ? 'bad' : 'idle'">fail2ban {{ f2b.running ? "is running" : f2b.installed ? "is stopped" : "is not installed" }}</Status></template>
    <form v-if="f2b.installed" class="flex flex-wrap items-start gap-4 p-5" @submit.prevent="valid && save(Number(attempts.draft.value))">
      <Field v-slot="{ id, invalid }" class="w-64" label="Failed logins before a ban" :hint="`Default: ${f2b.attempts_default ?? 3}`" :error="errors.fields.value.attempts ?? errors.message.value"><Input :id="id" v-model="attempts.draft.value" type="number" min="1" max="100" class="font-mono" :aria-invalid="invalid" /></Field>
      <div class="mt-[26px] flex gap-2">
        <Button type="submit" variant="outline" :disabled="!valid || !attempts.dirty.value || isBusy('firewall/attempts')">Save</Button>
        <Button v-if="f2b.attempts_custom != null" type="button" variant="ghost" :disabled="isBusy('firewall/attempts')" @click="save(null)">Back to the default</Button>
      </div>
      <InfoBanner v-if="f2b.attempts_pending" class="w-full" variant="warning">Saved as {{ f2b.attempts_custom }}, but fail2ban still runs with {{ f2b.attempts }}. Restart it from Services.</InfoBanner>
    </form>
    <p v-else class="px-5 py-5 text-[13px] text-muted-foreground">fail2ban is not installed on this server, so failed logins are not banned.</p>
  </Section>
  <CrowdSecSection v-if="firewall.crowdsec" :crowdsec="firewall.crowdsec" />
</template>
