<script setup lang="ts">
import { ArrowUpRight, KeyRound, ShieldCheck, X } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { str } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../../useServer";
import { siteUrl, type App } from "../app";
import { expiry, wwwChoices, type OwnCertificate, type WwwPair } from "../domains/certificate";
import CertificateDialog from "../domains/CertificateDialog.vue";
import { domainProblem } from "../rules";
import { useApp } from "../useApp";

/** Which addresses the app answers on, and the certificate they are served with. */
const { server } = useServer();
const { app, name, key, path, data } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors();

const aliases = useServerData<string[]>(data("aliases"), (api) => api.get(path("aliases")));
const www = useServerData<WwwPair>(data("www"), (api) => api.get(path("www")));
const own = useServerData<OwnCertificate>(data("ssl/custom"), (api) => api.get(path("ssl", "custom")));
const accounts = useServerData<{ account?: string }[]>("ssl/dns", (api) => api.get("/ssl/dns"));
const apps = useServerData<App[]>("apps", (api) => api.get("/apps"), { immediate: false });

const list = computed(() => aliases.data.value ?? app.value.aliases ?? []);
const reads = [key, data("aliases"), data("www"), "apps"];

/** What was added since the certificate was last issued: it does not cover it. */
const uncovered = ref<string[]>([]);
const alias = ref("");
const adding = ref("");
const typed = computed(() => alias.value.trim().toLowerCase());
const wrong = computed(() => {
  if (typed.value === "") return null;
  const owners: Record<string, string> = {};
  for (const other of [...(apps.data.value ?? []), app.value]) for (const domain of [other.domain, ...(other.aliases ?? [])]) if (domain) owners[domain.toLowerCase()] = other.app;
  return domainProblem(typed.value, owners);
});

async function add(): Promise<void> {
  if (!typed.value || wrong.value) return;
  const domain = typed.value;
  adding.value = domain;
  await run("aliases", (api) => api.post(path("aliases", domain)), {
    label: `Add ${domain}`,
    done: `${domain} answers now`,
    refresh: reads,
    form: errors,
    accepted: () => (alias.value = ""),
    after: () => uncovered.value.push(domain),
  });
}
async function remove(domain: string): Promise<void> {
  if (!(await confirm({ title: `Remove ${domain}?`, body: `${name} stops answering on it. The DNS of the domain is not touched.`, action: "Remove domain" }))) return;
  await run(`aliases/${domain}`, (api) => api.delete(path("aliases", domain)), { label: `Remove ${domain}`, done: `${domain} removed`, refresh: reads, after: () => (uncovered.value = uncovered.value.filter((d) => d !== domain)) });
}

const other = computed(() => {
  const pair = www.data.value;
  if (!pair?.apex || !pair.www) return null;
  const served = [str(app.value.domain), ...list.value];
  return [pair.apex, pair.www].find((domain) => !served.includes(domain)) ?? null;
});
const CALLS: Record<string, string> = { "": "clear", "to-root": "force-to-root", "from-root": "force-from-root" };
const setWww = (choice: string): Promise<boolean> =>
  run("www", (api) => api.post(path("www", CALLS[choice] ?? "clear")), { label: "Change the www redirect", done: "Redirect changed", refresh: reads });
const addOther = (): Promise<boolean> => {
  const domain = other.value ?? "";
  return run("www", (api) => api.post(path("www", "add")), { label: `Add ${domain}`, done: `${domain} answers now`, refresh: reads, after: () => uncovered.value.push(domain) });
};

const served = computed(() => own.data.value?.installed === true && own.data.value.active === true);
const installing = ref(false);
const notes = ref<string[]>([]);
const issuing = ref(false);
const how = ref<"http" | "dns">("http");
const account = ref("");
const wildcard = ref(false);
const accountNames = computed(() => (accounts.data.value ?? []).map((row) => str(row.account)).filter(Boolean));
const issueErrors = useFormErrors();

function openIssue(): void {
  issueErrors.clear();
  how.value = "http";
  account.value = accountNames.value[0] ?? "";
  if (accountNames.value.length === 0 && !served.value) void issue();
  else issuing.value = true;
}
async function issue(): Promise<void> {
  const body: Record<string, unknown> = {};
  if (served.value) body.replace_custom = true;
  if (how.value === "dns") Object.assign(body, { dns: "cloudflare", account: account.value, wildcard: wildcard.value });
  await run("ssl", (api) => api.post(path("ssl"), body), {
    label: `Certificate of ${name}`,
    done: "Certificate issued",
    refresh: [key, data("ssl/custom"), "apps"],
    show: true,
    form: issuing.value ? issueErrors : undefined,
    accepted: () => (issuing.value = false),
    after: () => {
      uncovered.value = [];
      notes.value = [];
    },
  });
}
const force = (): Promise<boolean> => run("ssl/force", (api) => api.post(path("ssl", "force")), { label: "Send HTTP to HTTPS", done: "Every visit is on HTTPS now", refresh: [key, "apps"] });

async function removeOwn(): Promise<void> {
  if (!(await confirm({ title: "Remove your certificate?", body: `${name} goes back to its Let's Encrypt certificate, or to plain http:// when it has none.`, action: "Remove certificate" }))) return;
  await run("ssl/custom", (api) => api.delete(path("ssl", "custom")), {
    label: "Remove the certificate",
    done: "Certificate removed",
    refresh: [key],
    after: (reply) => {
      own.mutate((reply.data ?? {}) as OwnCertificate);
      notes.value = Array.isArray(reply.notes) ? reply.notes.map(String) : [];
    },
  });
}
function installed(certificate: OwnCertificate, said: string[]): void {
  own.mutate(certificate);
  notes.value = said;
  uncovered.value = [];
}
const open = (domain: string): Promise<boolean> => toastOnError("Could not open the browser", () => openInBrowser(siteUrl({ ...app.value, domain })));
</script>

<template>
  <Section title="Domains" :description="server?.ip ? `Every domain below shows ${name}. Point their DNS at ${server.ip}.` : `Every domain below shows ${name}.`" flush>
    <ul>
      <li v-for="domain in [str(app.domain), ...list]" :key="domain" class="group flex h-11 items-center gap-3 border-b px-5 text-[13px]">
        <button type="button" class="inline-flex min-w-0 items-center gap-1 font-mono text-[12.5px] hover:text-brand" title="Open in the browser" @click="open(domain)"><span class="truncate">{{ domain }}</span><ArrowUpRight class="size-3.5 shrink-0 text-faint" /></button>
        <span v-if="domain === app.domain" class="border px-1.5 text-[11px] leading-[18px] text-muted-foreground">Main</span>
        <Status v-if="uncovered.includes(domain)" tone="warn">Not in the certificate yet</Status>
        <Button v-if="domain !== app.domain" variant="ghost" size="icon" class="ml-auto size-8 text-muted-foreground hover:text-destructive" :disabled="isBusy(`aliases/${domain}`)" :aria-label="`Remove ${domain}`" :title="`Remove ${domain}`" @click="remove(domain)"><Spinner v-if="isBusy(`aliases/${domain}`)" class="size-4" /><X v-else /></Button>
      </li>
      <li v-if="isBusy('aliases')" class="flex h-11 items-center gap-3 border-b px-5 text-[13px] text-muted-foreground"><Spinner class="size-3.5" />Adding <span class="font-mono text-[12.5px]">{{ adding }}</span></li>
    </ul>
    <form class="px-5 py-3" @submit.prevent="add">
      <div class="flex gap-2">
        <Input v-model="alias" class="h-8 font-mono text-[13px]" placeholder="www.example.com" aria-label="Another domain" @focus="apps.refresh()" />
        <Button type="submit" variant="outline" size="sm" class="h-8 shrink-0" :disabled="!typed || !!wrong || isBusy('aliases')">Add domain</Button>
      </div>
      <p v-if="wrong || errors.message.value" class="mt-1.5 text-xs text-destructive" role="alert">{{ wrong ?? errors.message.value }}</p>
    </form>
  </Section>

  <InfoBanner v-if="uncovered.length && !served" variant="warning">
    <span class="flex flex-wrap items-center gap-x-3 gap-y-1">{{ uncovered.join(", ") }} shows a certificate error until the certificate is issued again. <button type="button" class="font-medium underline underline-offset-2" :disabled="isBusy('ssl')" @click="openIssue">Issue it now</button></span>
  </InfoBanner>

  <Section v-if="www.data.value?.apex && www.data.value.www" title="With or without www" description="Search engines and cookies like one address better than two.">
    <div v-if="other" class="flex items-center gap-4 text-[13px]">
      <p class="min-w-0 flex-1 text-muted-foreground">Only one of the two answers. <span class="font-mono text-[12.5px] text-foreground">{{ other }}</span> is not a domain of this app.</p>
      <Button variant="outline" size="sm" :disabled="isBusy('www')" @click="addOther"><Spinner v-if="isBusy('www')" class="size-3.5" />Add {{ other }}</Button>
    </div>
    <div v-else class="flex items-center gap-3">
      <SegmentedControl :model-value="www.data.value.redirect ?? ''" :options="wwwChoices(www.data.value)" variant="plain" size="md" manual-activation :disabled="isBusy('www')" aria-label="Which address visitors end up on" @update:model-value="setWww" />
      <Spinner v-if="isBusy('www')" class="size-4" />
    </div>
  </Section>

  <Section title="Certificate" :description="served ? 'Served with a certificate of your own. Nothing renews it, so install the next one before it expires.' : 'Let\'s Encrypt, for the main domain and every other one. Cipi renews it by itself.'">
    <template #actions>
      <Button v-if="served" variant="outline" size="sm" :disabled="isBusy('ssl')" @click="openIssue"><ShieldCheck /> Go back to Let's Encrypt</Button>
      <Button v-else variant="outline" size="sm" :disabled="isBusy('ssl')" @click="openIssue"><Spinner v-if="isBusy('ssl')" class="size-3.5" /><ShieldCheck v-else /> {{ app.force_https ? "Issue again" : "Issue a certificate" }}</Button>
    </template>
    <Details>
      <DetailRow label="HTTPS">
        <Status :tone="app.force_https ? 'ok' : 'warn'">{{ app.force_https ? "Every visit is sent to https://" : "Visits over http:// stay there" }}</Status>
        <template #action><Button variant="ghost" size="sm" :disabled="isBusy('ssl/force')" :title="app.force_https ? 'Writes the redirect of the web server again' : undefined" @click="force"><Spinner v-if="isBusy('ssl/force')" class="size-3.5" />{{ app.force_https ? "Apply again" : "Always use HTTPS" }}</Button></template>
      </DetailRow>
    </Details>
    <InfoBanner v-for="note in notes" :key="note" variant="warning" class="mt-3">{{ note }}</InfoBanner>
    <p class="eyebrow mb-1 mt-6">Your own certificate</p>
    <Remote v-slot="{ data: certificate }" :from="own" what="Your own certificate" height="4rem" bare>
      <template v-if="certificate.installed">
        <InfoBanner v-if="!certificate.active" variant="warning" class="mb-2 mt-2">It is on the server, but the app is not served with it. Install it again, or remove it.</InfoBanner>
        <Details>
          <DetailRow label="For" :value="(certificate.names ?? []).join(', ') || null" mono />
          <DetailRow label="Issued by" :value="`${certificate.issuer ?? 'Unknown'}${certificate.self_signed ? ', self-signed' : ''}`" />
          <DetailRow label="Expires"><Status :tone="expiry(certificate).tone">{{ expiry(certificate).text }}</Status></DetailRow>
          <DetailRow v-if="(certificate.chain_length ?? 2) <= 1 && !certificate.self_signed" label="Chain"><Status tone="warn">Missing: some browsers will not trust it</Status></DetailRow>
        </Details>
      </template>
      <p v-else class="max-w-[68ch] text-[13px] leading-relaxed text-muted-foreground">One you bought, or from your company's authority, is served in place of Let's Encrypt's.</p>
      <div class="mt-3 flex gap-2">
        <Button variant="outline" size="sm" @click="installing = true"><KeyRound /> {{ certificate.installed ? "Install the next one" : "Install a certificate" }}</Button>
        <Button v-if="certificate.installed" variant="ghost" size="sm" :disabled="isBusy('ssl/custom')" @click="removeOwn">Remove</Button>
      </div>
    </Remote>
    <template v-if="accountNames.length === 0" #note>
      <span class="flex flex-wrap items-center gap-x-1.5">For a wildcard, add a Cloudflare account on the server first, then run <CopyText :value="`sudo cipi ssl install ${name} --dns=cloudflare --wildcard`" label="the command" /></span>
    </template>
  </Section>

  <CertificateDialog v-model:open="installing" :next="own.data.value?.installed === true" @installed="installed" />
  <FormDialog v-model:open="issuing" title="Issue a certificate" action="Issue" :busy="isBusy('ssl')" :errors="issueErrors" @submit="issue">
    <InfoBanner v-if="served">Yours keeps serving until this one is there, and is then removed.</InfoBanner>
    <Field v-if="accountNames.length" label="How Let's Encrypt checks the domain" :hint="how === 'http' ? 'It visits every domain, so their DNS has to point at this server already.' : 'It reads a DNS record that Cipi writes in Cloudflare. Works before the site is reachable.'">
      <SegmentedControl :model-value="how" :options="[{ value: 'http', label: 'By visiting it' }, { value: 'dns', label: 'By its DNS' }]" variant="plain" size="md" aria-label="How the domain is checked" @update:model-value="how = $event as 'http' | 'dns'" />
    </Field>
    <template v-if="how === 'dns'">
      <Field v-slot="{ id }" label="Cloudflare account"><Select :id="id" v-model="account" class="h-9 w-full" :options="accountNames.map((value) => ({ value, label: value }))" /></Field>
      <Check v-model="wildcard" label="Cover every subdomain" hint="Adds a wildcard, so new subdomains need no new certificate." />
    </template>
  </FormDialog>
</template>
