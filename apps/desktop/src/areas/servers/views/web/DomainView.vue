<script setup lang="ts">
import { ExternalLink, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import { openInBrowser } from "@/ipc/client";

import { count, str } from "../../lib/format";
import { readStatus } from "../../lib/status";
import AppLink from "../../ui/AppLink.vue";
import Check from "../../ui/Check.vue";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

interface ServerDomain {
  configured?: boolean;
  domain?: string | null;
  webhooks?: { url?: string; certificate?: boolean; apps?: string[] };
  api_domain?: string | null;
  api_suggestion?: string | null;
  previews?: { app?: string; branch?: string; domain?: string; name?: string }[];
}

const domain = useServerData("server/domain", (api) => api.get<ServerDomain>("/server/domain"));
const status = useServerData("status", async (api) => readStatus(await api.get("/status")));
const { run, isBusy } = useActions();
const errors = useFormErrors(["domain"]);
const busy = computed(() => isBusy("server/domain"));

const base = computed(() => str(domain.data.value?.domain));
const example = computed(() => base.value || "example.com");
const cert = computed(() => domain.data.value?.webhooks?.certificate === true);

const editing = ref(false);
const typed = ref("");
const ssl = ref(true);
const skipDns = ref(false);
function edit(): void {
  errors.clear();
  typed.value = base.value ? `*.${base.value}` : "";
  ssl.value = true;
  skipDns.value = false;
  editing.value = true;
}
const save = (): void =>
  void run("server/domain", (api) => api.put("/server/domain", { domain: typed.value.trim(), ssl: ssl.value, skip_dns_check: skipDns.value }), {
    label: "Set the server's domain",
    form: errors,
    refresh: ["server/domain"],
    accepted: () => (editing.value = false),
  });
const sync = (): void => void run("server/domain", (api) => api.post("/server/domain/sync"), { label: "Write the webhook addresses again", done: "Webhook addresses written", refresh: ["server/domain"] });
const remove = (): void =>
  void run("server/domain", (api) => api.delete("/server/domain"), {
    label: "Remove the server's domain",
    confirm: { title: `Remove ${base.value} from this server?`, body: "The webhook address stops answering. Webhooks go back to each app's own domain, where a Laravel app needs the cipi/agent package to deploy on push.", action: "Remove domain", icon: Trash2 },
    refresh: ["server/domain"],
  });
const visit = (host: string): void => void openInBrowser(`https://${host}`);
</script>

<template>
  <ServerPage title="Domain" :refreshing="domain.refreshing.value" @refresh="domain.refresh()">
    <Remote v-slot="{ data }" :from="domain" what="The server's domain" height="260px">
      <Section title="The server's own domain" description="One wildcard DNS record that points here, under which Cipi makes the names it needs: webhooks that deploy on push, an address for each preview of a branch, a name for the API. Your apps keep the domains they have.">
        <template #actions>
          <Button v-if="!data.configured" size="sm" @click="edit">Set a domain</Button>
          <template v-else>
            <Button variant="outline" size="sm" :disabled="busy" @click="sync"><RefreshCw /> Write webhooks again</Button>
            <Button variant="outline" size="sm" :disabled="busy" @click="edit">Change</Button>
            <Button variant="ghost" size="sm" :disabled="busy" @click="remove"><Trash2 /> Remove</Button>
          </template>
        </template>
        <Details>
          <DetailRow label="Record"><CopyText v-if="data.configured" :value="`*.${base}`" label="record" /><span v-else class="text-faint">Not set</span></DetailRow>
          <DetailRow label="Deploy on push">
            <template v-if="data.configured">
              <CopyText :value="data.webhooks?.url ?? `https://webhooks.${base}/<app>`" label="webhook address" />
              <p class="text-xs text-muted-foreground">{{ count(data.webhooks?.apps?.length ?? 0, "app answers", "apps answer") }} there, without the cipi/agent package</p>
            </template>
            <span v-else class="text-muted-foreground">Every app at <span class="font-mono text-[12.5px]">https://webhooks.{{ example }}/&lt;app&gt;</span>, without the cipi/agent package</span>
          </DetailRow>
          <DetailRow v-if="data.configured" label="Certificate"><Status :tone="cert ? 'ok' : 'warn'">{{ cert ? "Installed" : "Not yet" }}</Status></DetailRow>
          <DetailRow label="Previews"><span class="text-muted-foreground"><span class="font-mono text-[12.5px]">&lt;app&gt;-&lt;branch&gt;-&lt;random&gt;.{{ example }}</span></span></DetailRow>
          <DetailRow label="API"><span class="text-muted-foreground"><span class="font-mono text-[12.5px]">{{ data.api_domain || data.api_suggestion || `api.${example}` }}</span>{{ data.api_domain ? "" : ", offered when the API is installed again without a domain" }}</span></DetailRow>
        </Details>
      </Section>
      <InfoBanner v-if="data.configured && !cert" variant="warning">Git providers call webhooks over HTTPS: they fail until the certificate is there. Change the domain and leave "Issue the certificate" on.</InfoBanner>
      <Section v-if="data.configured" title="Previews" description="Branches with an address of their own. Created on the app's page, removed when the branch is deleted." :count="data.previews?.length ?? 0" flush>
        <DataTable
          label="Previews"
          :rows="data.previews ?? []"
          :row-key="(p) => p.name ?? p.domain ?? ''"
          empty="No branch has a preview yet."
          :columns="[
            { key: 'app', label: 'App' },
            { key: 'branch', label: 'Branch', mono: true },
            { key: 'domain', label: 'Address', mono: true },
            { key: 'actions', label: '', align: 'right' },
          ]"
        >
          <template #app="{ row }"><AppLink v-if="row.app" :app="row.app" section="previews" /></template>
          <template #actions="{ row }"><Button v-if="row.domain" variant="ghost" size="sm" @click="visit(row.domain)"><ExternalLink /> Open</Button></template>
        </DataTable>
      </Section>
    </Remote>
    <FormDialog v-model:open="editing" title="The server's domain" :action="base ? 'Save domain' : 'Set domain'" :busy="busy" :errors="errors" :disabled="!typed.trim()" @submit="save">
      <p class="text-[13px] leading-relaxed text-muted-foreground">
        First add the record at your DNS provider: type <span class="font-mono text-foreground">A</span>, name <span class="font-mono text-foreground">*</span> or a level down such as <span class="font-mono text-foreground">*.cipi</span>, value
        <CopyText v-if="status.data.value?.ip" :value="status.data.value.ip" label="address" class="align-baseline" /><template v-else>the address of this server</template>. Cipi checks that it arrives here before it changes anything.
      </p>
      <Field v-slot="{ id, invalid }" label="Wildcard record" :error="errors.fields.value.domain">
        <Input :id="id" v-model="typed" class="font-mono" placeholder="*.example.com" autocomplete="off" autocapitalize="none" spellcheck="false" :aria-invalid="invalid" />
      </Field>
      <Check v-model="ssl" label="Issue the certificate" hint="For the webhook address, which Git providers call over HTTPS." />
      <Check v-model="skipDns" label="Skip the DNS check" hint="Only when the server is behind a proxy and cannot see its own public address." />
    </FormDialog>
  </ServerPage>
</template>
