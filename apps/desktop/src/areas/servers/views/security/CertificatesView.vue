<script setup lang="ts">
import { KeyRound, Plus, RefreshCw } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { segment } from "../../api";
import { count, day, daysUntil } from "../../lib/format";
import { useActions, useFormErrors, useServerData } from "../../useServer";
import AppLink from "../../ui/AppLink.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import TextArea from "../../ui/TextArea.vue";

interface Held {
  name: string;
  wildcard: string;
  app?: string;
  wildcard_app?: string;
  https?: boolean;
  http3?: boolean;
}
interface Acme {
  ca?: "letsencrypt" | "custom";
  server?: string | null;
  eab?: boolean;
  eab_kid?: string | null;
  reachable?: boolean | null;
  error?: string | null;
  certificates?: string[];
}
interface Authority {
  name: string;
  subject?: string;
  expires?: string;
  sha256?: string;
}
interface DnsAccount {
  account: string;
  provider?: string;
  certificates?: string[];
}

/** Where certificates come from and what the server trusts. The certificate of
 *  an app is on the page of the app. */
const { run, isBusy } = useActions();
const wildcards = useServerData("nginx/wildcards", (api) => api.get<{ names?: Held[] }>("/nginx/wildcards"));
const held = computed(() => wildcards.data.value?.names ?? []);
const sync = (): void => void run("nginx/wildcards", (api) => api.post("/nginx/wildcards/sync"), { label: "Check the names again", done: "Checked against what nginx loads", refresh: ["nginx/wildcards"] });

const acme = useServerData("ssl/acme", (api) => api.get<Acme>("/ssl/acme"));
const own = computed(() => acme.data.value?.ca === "custom" && !!acme.data.value.server);
const acmeErrors = useFormErrors(["server", "eab_kid", "eab_hmac"]);
const authority = ref<{ server: string; kid: string; hmac: string } | null>(null);
const saveAcme = (): void => {
  const a = authority.value;
  if (!a) return;
  void run("ssl/acme", (api) => api.put("/ssl/acme", { server: a.server.trim(), ...(a.kid.trim() ? { eab_kid: a.kid.trim() } : {}), ...(a.hmac.trim() ? { eab_hmac: a.hmac.trim() } : {}) }), {
    label: "Change where certificates come from",
    done: "New certificates come from your authority",
    form: acmeErrors,
    refresh: ["ssl/acme"],
    accepted: () => (authority.value = null),
  });
};
const letsEncrypt = (): void =>
  void run("ssl/acme", (api) => api.delete("/ssl/acme"), {
    label: "Go back to Let's Encrypt",
    confirm: { title: "Ask Let's Encrypt for new certificates again?", body: "The ones your authority issued keep renewing from it until they are asked for again.", action: "Use Let's Encrypt", calm: true },
    done: "New certificates come from Let's Encrypt",
    refresh: ["ssl/acme"],
  });

const trusted = useServerData("ssl/trust", (api) => api.get<Authority[]>("/ssl/trust"));
const caErrors = useFormErrors(["certificate", "name"]);
const adding = ref<{ pem: string; name: string } | null>(null);
const trust = (): void => {
  const a = adding.value;
  if (!a) return;
  void run("ssl/trust", (api) => api.post("/ssl/trust", { certificate: a.pem.trim(), ...(a.name.trim() ? { name: a.name.trim() } : {}) }), { label: "Trust the authority", done: "The server trusts what it signs", form: caErrors, refresh: ["ssl/trust", "ssl/acme"], accepted: () => (adding.value = null) });
};
const distrust = (name: string): void =>
  void run("ssl/trust", (api) => api.delete(`/ssl/trust/${segment(name)}`), {
    label: `Stop trusting ${name}`,
    confirm: { title: `Stop trusting ${name}?`, body: "What it signed is no longer trusted on this server: health checks, Git and calls to services that use it fail until another authority covers them.", action: "Stop trusting" },
    done: `${name} is no longer trusted`,
    refresh: ["ssl/trust"],
  });
const expiry = (ca: Authority): "ok" | "warn" | "bad" => {
  const left = daysUntil(ca.expires);
  return left === null || left > 30 ? "ok" : left > 0 ? "warn" : "bad";
};

const dns = useServerData("ssl/dns", (api) => api.get<DnsAccount[]>("/ssl/dns"));
const dnsErrors = useFormErrors(["name", "token"]);
const account = ref<{ name: string; token: string; known: boolean } | null>(null);
const saveAccount = (): void => {
  const a = account.value;
  if (!a) return;
  void run("ssl/dns", (api) => api.put("/ssl/dns", { name: a.name.trim() || "default", token: a.token.trim() }), { label: "Save the DNS account", done: a.known ? "Token replaced" : "Account added", form: dnsErrors, refresh: ["ssl/dns"], accepted: () => (account.value = null) });
};
const forget = (a: DnsAccount): void =>
  void run("ssl/dns", (api) => api.delete(`/ssl/dns/${segment(a.account)}`), { label: `Remove the account ${a.account}`, confirm: { title: `Remove the account ${a.account}?`, body: "Its token is deleted from the server. No certificate can be asked for through it any more.", action: "Remove account" }, done: `${a.account} removed`, refresh: ["ssl/dns"] });
const refreshAll = (): void => [wildcards, acme, trusted, dns].forEach((d) => void d.refresh());
</script>

<template>
  <ServerPage title="Certificates" :refreshing="acme.refreshing.value" @refresh="refreshAll">
    <Section v-if="held.length" title="Names that wait for a certificate" description="Each one falls under the wildcard of another app. Until it has a certificate of its own, HTTPS would show the other app, so it is refused instead." :count="held.length" flush>
      <template #actions><Button variant="outline" size="sm" :disabled="isBusy('nginx/wildcards')" @click="sync"><RefreshCw /> Check again</Button></template>
      <DataTable
        label="Names under another app's wildcard"
        :rows="held"
        :row-key="(h) => h.name"
        :columns="[
          { key: 'name', label: 'Name' },
          { key: 'wildcard', label: 'Under' },
          { key: 'on', label: 'Refused on', from: 'md' },
          { key: 'actions', label: '', align: 'right' },
        ]"
      >
        <template #name="{ row }"><span class="font-mono text-[12.5px]">{{ row.name }}</span><span v-if="row.app" class="block text-xs text-muted-foreground"><AppLink :app="row.app" /></span></template>
        <template #wildcard="{ row }"><span class="font-mono text-[12.5px]">{{ row.wildcard }}</span><span v-if="row.wildcard_app" class="block text-xs text-muted-foreground"><AppLink :app="row.wildcard_app" /></span></template>
        <template #on="{ row }"><span class="text-muted-foreground">{{ [row.https ? "HTTPS" : "", row.http3 ? "HTTP/3" : ""].filter(Boolean).join(" and ") || "-" }}</span></template>
        <template #actions="{ row }"><AppLink v-if="row.app" :app="row.app" class="text-brand">Get its certificate</AppLink></template>
      </DataTable>
    </Section>

    <Remote v-slot="{ data }" :from="acme" what="Certificates" height="160px">
      <Section title="Where new certificates come from" description="Every certificate this server asks for, for apps, previews and its API. Each one renews where it was issued.">
        <template #actions>
          <Button v-if="own" variant="ghost" size="sm" :disabled="isBusy('ssl/acme')" @click="letsEncrypt">Use Let's Encrypt</Button>
          <Button variant="outline" size="sm" @click="(acmeErrors.clear(), (authority = { server: data.server ?? '', kid: data.eab_kid ?? '', hmac: '' }))">{{ own ? "Change" : "Use another authority" }}</Button>
        </template>
        <Details v-if="own">
          <DetailRow label="Authority" :value="data.server" copy />
          <DetailRow label="Answers"><Status :tone="data.reachable === false ? 'bad' : data.reachable ? 'ok' : 'idle'">{{ data.reachable === false ? `No. ${data.error ?? ""}` : data.reachable ? "Yes" : "Not checked" }}</Status></DetailRow>
          <DetailRow v-if="data.eab" label="Account" :value="data.eab_kid" mono />
          <DetailRow label="Issued" :value="data.certificates?.length ? data.certificates.join(', ') : 'No certificate yet'" />
        </Details>
        <Status v-else tone="ok">Let's Encrypt</Status>
      </Section>
    </Remote>

    <Section title="DNS accounts" description="Cloudflare accounts that prove a domain through its DNS. They are for wildcard certificates, and for servers the internet cannot reach." :count="dns.data.value?.length" flush>
      <template #actions><Button variant="outline" size="sm" @click="(dnsErrors.clear(), (account = { name: '', token: '', known: false }))"><Plus /> Add account</Button></template>
      <Remote v-slot="{ data }" :from="dns" what="DNS accounts" height="100px" bare>
        <DataTable
          label="DNS accounts"
          :rows="data"
          :row-key="(a) => a.account"
          empty="No account yet."
          :columns="[
            { key: 'account', label: 'Account' },
            { key: 'certificates', label: 'Renews' },
            { key: 'actions', label: '', align: 'right', class: 'w-14' },
          ]"
        >
          <template #account="{ row }"><span class="font-medium">{{ row.account }}</span><span class="block text-xs capitalize text-muted-foreground">{{ row.provider ?? "cloudflare" }}</span></template>
          <template #certificates="{ row }"><span v-if="row.certificates?.length" class="font-mono text-[12.5px]">{{ row.certificates.join(", ") }}</span><span v-else class="text-faint">No certificate</span></template>
          <template #actions="{ row }">
            <RowMenu
              :name="row.account"
              :busy="isBusy('ssl/dns')"
              :actions="[
                { label: 'Replace its token', icon: KeyRound, run: () => (dnsErrors.clear(), (account = { name: row.account, token: '', known: true })) },
                { label: 'Remove', danger: true, blocked: row.certificates?.length ? `${count(row.certificates.length, 'certificate')} still ${row.certificates.length === 1 ? 'renews' : 'renew'} with it` : null, run: () => forget(row) },
              ]"
            />
          </template>
        </DataTable>
      </Remote>
    </Section>

    <Section title="Trusted authorities" description="Authorities of your own that this server trusts besides the public ones. curl, PHP, Git, Composer and certbot on the server accept what they sign." :count="trusted.data.value?.length" flush>
      <template #actions><Button variant="outline" size="sm" @click="(caErrors.clear(), (adding = { pem: '', name: '' }))"><Plus /> Trust an authority</Button></template>
      <Remote v-slot="{ data }" :from="trusted" what="Trusted authorities" height="100px" bare>
        <DataTable
          label="Trusted authorities"
          :rows="data"
          :row-key="(ca) => ca.name"
          empty="Only the public ones."
          :columns="[
            { key: 'name', label: 'Authority' },
            { key: 'sha256', label: 'Fingerprint', from: 'lg' },
            { key: 'expires', label: 'Expires' },
            { key: 'actions', label: '', align: 'right', class: 'w-32' },
          ]"
        >
          <template #name="{ row }"><span class="font-medium">{{ row.name }}</span><span class="block text-xs text-muted-foreground">{{ row.subject }}</span></template>
          <template #sha256="{ row }"><span class="selectable block max-w-[42ch] break-all font-mono text-[11.5px] text-muted-foreground">{{ row.sha256 }}</span></template>
          <template #expires="{ row }"><Status :tone="expiry(row)">{{ day(row.expires) }}</Status></template>
          <template #actions="{ row }"><Button variant="ghost" size="sm" :disabled="isBusy('ssl/trust')" @click="distrust(row.name)">Stop trusting</Button></template>
        </DataTable>
      </Remote>
      <template #note>
        <span class="flex flex-wrap items-center gap-x-1.5">A certificate you already have is installed on the page of its app. The one of the API, on the server: <CopyText value="sudo cipi api ssl --cert=FILE --key=FILE" label="command" /></span>
      </template>
    </Section>

    <FormDialog :open="authority !== null" title="Use another authority" action="Use it" width="lg" :busy="isBusy('ssl/acme')" :disabled="!/^https:\/\/\S+$/.test(authority?.server.trim() ?? '')" :errors="acmeErrors" @update:open="authority = null" @submit="saveAcme">
      <template v-if="authority">
        <p class="text-[13px] leading-relaxed text-muted-foreground">For a server the internet cannot reach: the ACME server of an authority of yours, such as step-ca, Vault or EJBCA. It is asked before anything is saved.</p>
        <Field v-slot="{ id, invalid }" label="ACME directory" :error="acmeErrors.fields.value.server"><Input :id="id" v-model="authority.server" class="font-mono" placeholder="https://ca.example.com/acme/acme/directory" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
        <InfoBanner v-if="!trusted.data.value?.length">If your authority signed the certificate of that address itself, trust the authority first.</InfoBanner>
        <div class="grid gap-4 sm:grid-cols-2">
          <Field v-slot="{ id, invalid }" label="Account key ID" optional hint="Only when your authority asks for one." :error="acmeErrors.fields.value.eab_kid"><Input :id="id" v-model="authority.kid" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
          <Field v-slot="{ id, invalid }" label="HMAC key" optional hint="Kept on the server, never shown again." :error="acmeErrors.fields.value.eab_hmac"><Input :id="id" v-model="authority.hmac" type="password" class="font-mono" autocomplete="new-password" :aria-invalid="invalid" /></Field>
        </div>
      </template>
    </FormDialog>
    <FormDialog :open="adding !== null" title="Trust an authority" action="Trust it" width="lg" :busy="isBusy('ssl/trust')" :disabled="!adding?.pem.includes('BEGIN CERTIFICATE') || adding.pem.includes('PRIVATE KEY')" :errors="caErrors" @update:open="adding = null" @submit="trust">
      <template v-if="adding">
        <Field v-slot="{ id }" label="Its certificate" hint="The root certificate in PEM. Never its key." :error="caErrors.fields.value.certificate ?? (adding.pem.includes('PRIVATE KEY') ? 'This holds a private key. Paste only the certificate.' : undefined)"><TextArea :id="id" v-model="adding.pem" :rows="9" mono placeholder="-----BEGIN CERTIFICATE-----" /></Field>
        <Field v-slot="{ id, invalid }" label="Name" optional hint="Lowercase letters, digits and dashes. Without it, the one in the certificate." :error="caErrors.fields.value.name"><Input :id="id" v-model="adding.name" class="font-mono" placeholder="internal" autocomplete="off" :aria-invalid="invalid" /></Field>
      </template>
    </FormDialog>
    <FormDialog :open="account !== null" :title="account?.known ? `Replace the token of ${account.name}` : 'Add a DNS account'" :action="account?.known ? 'Replace token' : 'Add account'" :busy="isBusy('ssl/dns')" :disabled="!account?.token.trim() || (!!account.name.trim() && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(account.name.trim()))" :errors="dnsErrors" @update:open="account = null" @submit="saveAccount">
      <template v-if="account">
        <Field v-if="!account.known" v-slot="{ id, invalid }" label="Name" optional hint="Lowercase letters, digits, dashes. Without it: default." :error="dnsErrors.fields.value.name"><Input :id="id" v-model="account.name" class="font-mono" placeholder="default" autocomplete="off" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Cloudflare API token" hint="It needs Zone, DNS, Edit on the domains of this account. It stays on the server, and is never shown again." :error="dnsErrors.fields.value.token"><Input :id="id" v-model="account.token" type="password" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      </template>
    </FormDialog>
  </ServerPage>
</template>
