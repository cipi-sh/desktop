<script setup lang="ts">
import { Gauge, Globe, KeyRound, Plus, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { answerOf, segment } from "../../../api";
import { mailEnv, usedOf, type Mailer, type MailCheck, type MailDomain, type MailLogin, type MailUser } from "../../../lib/mailer";
import { isDomain } from "../../../lib/rules";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Meter from "../../../ui/Meter.vue";
import OnceDialog, { type OnceRow } from "../../../ui/OnceDialog.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import DnsRecords from "./DnsRecords.vue";

const props = defineProps<{ mailer: Mailer }>();
const domains = useServerData("mailer/domains", async (api) => (await api.get<{ domains?: MailDomain[] }>("/mailer/domains")).domains ?? []);
const users = useServerData("mailer/users", async (api) => (await api.get<{ users?: MailUser[] }>("/mailer/users")).users ?? []);
const { run, isBusy } = useActions();
const ALL = ["mailer", "mailer/domains", "mailer/users"];
const names = computed(() => (domains.data.value ?? []).map((d) => d.domain));

const once = ref<{ title: string; rows: OnceRow[]; records: MailCheck[] } | null>(null);
function show(title: string, login: MailLogin | undefined, records: MailCheck[] = []): void {
  const rows = login
    ? [
        { label: "User", value: login.user },
        { label: "Password", value: login.password, masked: true },
        { label: "Lines for a Laravel app's .env", value: mailEnv(login.host ?? props.mailer.hostname ?? "", login.port ?? props.mailer.port ?? 587, login.user, login.password), masked: true },
      ]
    : [];
  if (rows.length || records.length) once.value = { title, rows, records };
}

const domainErrors = useFormErrors(["domain", "limit"]);
const newDomain = ref<{ domain: string; limit: string } | null>(null);
const addDomain = (): void => {
  const d = newDomain.value;
  if (!d) return;
  const domain = d.domain.trim().toLowerCase();
  void run("mailer/domains", (api) => api.post("/mailer/domains", { domain, limit: Number(d.limit) || 0 }), {
    label: `Add ${domain}`,
    form: domainErrors,
    refresh: ALL,
    accepted: (reply) => {
      newDomain.value = null;
      const said = answerOf<{ user?: MailLogin; records?: MailCheck[] }>(reply);
      show(`${domain} is ready`, said.user, said.records);
    },
  });
};
const limiting = ref<{ domain: string; limit: string } | null>(null);
const saveLimit = (): void => {
  const l = limiting.value;
  if (l) void run("mailer/domains", (api) => api.put(`/mailer/domains/${segment(l.domain)}/limit`, { limit: Number(l.limit) || 0 }), { label: `Change the limit of ${l.domain}`, done: "Daily limit saved", form: domainErrors, refresh: ALL, accepted: () => (limiting.value = null) });
};
const rotate = (domain: string): void =>
  void run("mailer/domains", (api) => api.post(`/mailer/domains/${segment(domain)}/rotate`), {
    label: `Make a new DKIM key for ${domain}`,
    confirm: { title: `Make a new DKIM key for ${domain}?`, body: "It signs from now on, so put its record in the DNS right after. Leave the old record there for a few days: mail already sent is still checked against it.", action: "Make new key", calm: true, icon: KeyRound },
    refresh: ALL,
    accepted: (reply) => show(`New DKIM key for ${domain}`, undefined, answerOf<{ records?: MailCheck[] }>(reply).records),
  });
const removeDomain = (d: MailDomain): void =>
  void run("mailer/domains", (api) => api.delete(`/mailer/domains/${segment(d.domain)}`), {
    label: `Remove ${d.domain}`,
    confirm: { title: `Remove ${d.domain} and its users?`, body: `${d.users?.length ? `${d.users.join(", ")} can no longer sign in, and its` : "Its"} DKIM key is deleted.`, action: "Remove domain", name: d.domain },
    done: `${d.domain} removed`,
    refresh: ALL,
  });

const dnsOf = ref<string | null>(null);
const dns = ref<MailCheck[] | null>(null);
const readDns = (domain: string): void => {
  if (dnsOf.value !== domain) dns.value = null;
  dnsOf.value = domain;
  void run("mailer/dns", (api) => api.get(`/mailer/domains/${segment(domain)}`), { label: `Read the DNS of ${domain}`, accepted: (reply) => (dns.value = answerOf<{ records?: MailCheck[] }>(reply).records ?? []) });
};

const userErrors = useFormErrors(["user", "limit"]);
const newUser = ref<{ name: string; domain: string; limit: string } | null>(null);
const addUser = (): void => {
  const u = newUser.value;
  if (!u) return;
  const user = `${u.name.trim().toLowerCase()}@${u.domain}`;
  void run("mailer/users", (api) => api.post("/mailer/users", { user, ...(Number(u.limit) ? { limit: Number(u.limit) } : {}) }), {
    label: `Add ${user}`,
    form: userErrors,
    refresh: ALL,
    accepted: (reply) => {
      newUser.value = null;
      show(`${user} can send`, answerOf<MailLogin>(reply));
    },
  });
};
const newPassword = (user: string): void =>
  void run("mailer/users", (api) => api.post(`/mailer/users/${segment(user)}/password`), {
    label: `Make a new password for ${user}`,
    confirm: { title: `Make a new password for ${user}?`, body: "The old one stops working at once: the apps that use it cannot send until they have the new one.", action: "Make new password", icon: KeyRound },
    accepted: (reply) => show(`New password of ${user}`, answerOf<MailLogin>(reply)),
  });
const removeUser = (user: string): void =>
  void run("mailer/users", (api) => api.delete(`/mailer/users/${segment(user)}`), { label: `Remove ${user}`, confirm: { title: `Remove ${user}?`, body: "It can no longer sign in: what sends with it gets an error.", action: "Remove user", icon: Trash2 }, done: `${user} removed`, refresh: ALL });
</script>

<template>
  <Section title="Domains" description="Mail from a domain is signed with its DKIM key, and its DNS says that this server may send for it." :count="names.length" flush>
    <template #actions><Button size="sm" @click="(domainErrors.clear(), (newDomain = { domain: '', limit: '500' }))"><Plus /> Add domain</Button></template>
    <Remote v-slot="{ data }" :from="domains" what="Domains" height="140px" bare>
      <DataTable
        label="Domains that send mail"
        :rows="data"
        :row-key="(d) => d.domain"
        empty="No domain yet. Add the one your apps send from."
        :columns="[
          { key: 'domain', label: 'Domain' },
          { key: 'today', label: 'Sent today' },
          { key: 'users', label: 'Users', from: 'md' },
          { key: 'selector', label: 'DKIM', mono: true, from: 'lg' },
          { key: 'actions', label: '', align: 'right', class: 'w-40' },
        ]"
      >
        <template #domain="{ row }"><span class="font-medium">{{ row.domain }}</span></template>
        <template #today="{ row }">
          <span class="flex items-center gap-3"><span class="w-28 shrink-0 tabular-nums">{{ row.sent_today.toLocaleString("en-US") }}<span class="text-faint">{{ row.limit ? ` of ${row.limit.toLocaleString("en-US")}` : ", no limit" }}</span></span><Meter v-if="usedOf(row.sent_today, row.limit) !== null" class="hidden w-20 lg:block" :percent="usedOf(row.sent_today, row.limit)" :label="`Daily limit of ${row.domain}`" /></span>
        </template>
        <template #users="{ row }"><span class="text-muted-foreground">{{ row.users?.length ?? 0 }}</span></template>
        <template #actions="{ row }">
          <span class="flex items-center justify-end gap-1">
            <Button variant="ghost" size="sm" @click="readDns(row.domain)"><Globe /> DNS</Button>
            <RowMenu
              :name="row.domain"
              :busy="isBusy('mailer/domains')"
              :actions="[
                { label: 'Change its daily limit', icon: Gauge, run: () => (domainErrors.clear(), (limiting = { domain: row.domain, limit: String(row.limit) })) },
                { label: 'Make a new DKIM key', icon: KeyRound, run: () => rotate(row.domain) },
                { label: 'Remove', icon: Trash2, danger: true, run: () => removeDomain(row) },
              ]"
            />
          </span>
        </template>
      </DataTable>
    </Remote>
  </Section>
  <Section title="Users" description="What an app signs in as. A user sends from addresses of its own domain." :count="users.data.value?.length" flush>
    <template #actions><Button variant="outline" size="sm" :disabled="!names.length" :title="names.length ? undefined : 'Add a domain first'" @click="(userErrors.clear(), (newUser = { name: '', domain: names[0] ?? '', limit: '' }))"><Plus /> Add user</Button></template>
    <Remote v-slot="{ data }" :from="users" what="Users" height="140px" bare>
      <DataTable
        label="Mail users"
        :rows="data"
        :row-key="(u) => u.user"
        empty="No user yet."
        :columns="[
          { key: 'user', label: 'User' },
          { key: 'today', label: 'Sent today' },
          { key: 'actions', label: '', align: 'right', class: 'w-14' },
        ]"
      >
        <template #user="{ row }"><CopyText :value="row.user" label="user" /></template>
        <template #today="{ row }"><span class="tabular-nums">{{ row.sent_today.toLocaleString("en-US") }}</span><span class="text-faint">{{ row.limit ? ` of ${row.limit.toLocaleString("en-US")}` : ", up to the limit of its domain" }}</span></template>
        <template #actions="{ row }">
          <RowMenu
            :name="row.user"
            :busy="isBusy('mailer/users')"
            :actions="[
              { label: 'Make a new password', icon: KeyRound, run: () => newPassword(row.user) },
              { label: 'Remove', icon: Trash2, danger: true, run: () => removeUser(row.user) },
            ]"
          />
        </template>
      </DataTable>
    </Remote>
    <template #note>
      <span class="flex flex-wrap items-center gap-x-1.5">Apps sign in at <CopyText :value="`${mailer.hostname}:${mailer.port}`" label="address" /> with STARTTLS.</span>
    </template>
  </Section>

  <FormDialog :open="newDomain !== null" title="Add a domain" action="Add domain" :busy="isBusy('mailer/domains')" :disabled="!isDomain(newDomain?.domain.trim() ?? '')" :errors="domainErrors" @update:open="newDomain = null" @submit="addDomain">
    <template v-if="newDomain">
      <Field v-slot="{ id, invalid }" label="Domain" :error="domainErrors.fields.value.domain"><Input :id="id" v-model="newDomain.domain" class="font-mono" placeholder="example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="Messages a day, at most" hint="0 for no limit." :error="domainErrors.fields.value.limit"><Input :id="id" v-model="newDomain.limit" type="number" min="0" class="font-mono" :aria-invalid="invalid" /></Field>
      <p class="text-xs text-muted-foreground">Next you get the records for its DNS and a first user with its password.</p>
    </template>
  </FormDialog>
  <FormDialog :open="limiting !== null" :title="`Daily limit of ${limiting?.domain ?? ''}`" action="Save limit" :busy="isBusy('mailer/domains')" :errors="domainErrors" @update:open="limiting = null" @submit="saveLimit">
    <Field v-if="limiting" v-slot="{ id }" label="Messages a day, at most" hint="0 for no limit. Past it a message is refused with a temporary error, and the app tries again later."><Input :id="id" v-model="limiting.limit" type="number" min="0" class="font-mono" /></Field>
  </FormDialog>
  <FormDialog :open="newUser !== null" title="Add a user" action="Add user" :busy="isBusy('mailer/users')" :disabled="!/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(newUser?.name.trim() ?? '')" :errors="userErrors" @update:open="newUser = null" @submit="addUser">
    <template v-if="newUser">
      <Field v-slot="{ id, invalid }" label="Address" :error="userErrors.fields.value.user">
        <div class="flex items-center gap-2">
          <Input :id="id" v-model="newUser.name" class="flex-1 font-mono" placeholder="orders" autocomplete="off" spellcheck="false" :aria-invalid="invalid" />
          <span class="text-muted-foreground">@</span>
          <Select v-model="newUser.domain" class="h-9 max-w-[45%]" aria-label="Domain" :options="names.map((d) => ({ value: d, label: d }))" />
        </div>
      </Field>
      <Field v-slot="{ id, invalid }" label="Messages a day, at most" optional hint="Without it, the limit of its domain." :error="userErrors.fields.value.limit"><Input :id="id" v-model="newUser.limit" type="number" min="0" class="font-mono" :aria-invalid="invalid" /></Field>
    </template>
  </FormDialog>
  <DialogFrame v-if="dnsOf" open width="lg" :title="`DNS of ${dnsOf}`" @update:open="dnsOf = null">
    <p class="mb-3 text-[13px] text-muted-foreground">What the DNS must say for mail from it to be trusted, and what the server found now.</p>
    <DnsRecords v-if="dns" :records="dns" />
    <p v-else class="py-8 text-center text-[13px] text-muted-foreground">Reading the DNS…</p>
    <template #footer><Button variant="outline" :disabled="isBusy('mailer/dns')" @click="readDns(dnsOf ?? '')"><RefreshCw /> Check again</Button></template>
  </DialogFrame>
  <OnceDialog v-if="once" :title="once.title" :rows="once.rows" :again="!once.rows.length" @close="once = null">
    <template v-if="once.records.length">
      <p class="text-[13px] text-muted-foreground">Put these records in its DNS. You can read them again from the list.</p>
      <DnsRecords :records="once.records" />
    </template>
  </OnceDialog>
</template>
