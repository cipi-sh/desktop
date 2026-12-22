<script setup lang="ts">
import { Download, RefreshCw } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { ago, count } from "../../../lib/format";
import AppLink from "../../../ui/AppLink.vue";
import DataTable from "../../../ui/DataTable.vue";
import Field from "../../../ui/Field.vue";
import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";

interface Scanned {
  app: string;
  kind?: string;
  enabled?: boolean;
  profile?: string;
  schedule?: string;
  at?: string;
  next?: string | null;
  last?: { at: string; score: number; grade: string } | null;
  counts?: Record<"critical" | "high" | "medium" | "low", number>;
  open?: number;
}
interface Tools {
  engines?: { id: string; profile?: string; only?: string | null; installed: boolean }[];
  wpscan_token?: boolean;
}

/** Every app's last grade, and the engines that scans run. A scan is started,
 *  and its findings are worked through, on the page of the app. */
const scanner = useServerData("secscan", async (api) => (await api.get<{ apps?: Scanned[] }>("/secscan")).apps ?? []);
const tools = useServerData("secscan/tools", (api) => api.get<Tools>("/secscan/tools"));
const { run, isBusy } = useActions();
const bad = (r: Scanned): number => (r.counts?.critical ?? 0) + (r.counts?.high ?? 0);
const rows = computed(() => [...(scanner.data.value ?? [])].sort((a, b) => bad(b) - bad(a) || (b.open ?? 0) - (a.open ?? 0) || Number(b.enabled ?? false) - Number(a.enabled ?? false)));
const engines = computed(() => tools.data.value?.engines ?? []);
const missing = computed(() => engines.value.filter((e) => !e.installed));
const missingStandard = computed(() => missing.value.some((e) => e.profile !== "deep" && e.profile !== "pentest"));
const worst = computed(() => rows.value.reduce((n, r) => n + bad(r), 0));
const grade = (g: string): Tone => (/^[AB]/.test(g) ? "ok" : /^C/.test(g) ? "warn" : "bad");
const when = (r: Scanned): string => (!r.enabled ? "Off" : r.schedule === "off" ? "By hand" : `${r.schedule === "weekly" ? "Weekly" : "Daily"} at ${r.at}, ${r.profile}`);
const SCAN: Record<string, string> = { quick: "Every scan", standard: "The standard scan", deep: "The deep scan", pentest: "The penetration test, started by hand only" };

const install = (which: "standard" | "all"): void => void run("secscan/tools", (api) => api.post("/secscan/tools/install", { engines: which }), { label: "Install the scan engines", refresh: ["secscan/tools"] });
const update = (): void => void run("secscan/tools", (api) => api.post("/secscan/tools/update"), { label: "Update the scan engines", refresh: ["secscan/tools"] });
const errors = useFormErrors(["token"]);
const token = ref<string | null>(null);
const saveToken = (): void =>
  void run("secscan/wpscan", (api) => api.put("/secscan/wpscan-token", { token: token.value?.trim() }), { label: "Save the WPScan token", done: "WPScan token saved", form: errors, refresh: ["secscan/tools"], accepted: () => (token.value = null) });
const forgetToken = (): void =>
  void run("secscan/wpscan", (api) => api.delete("/secscan/wpscan-token"), { label: "Remove the WPScan token", confirm: { title: "Remove the WPScan token?", body: "Plugins and themes of WordPress are no longer checked against its list of known flaws.", action: "Remove token" }, done: "WPScan token removed", refresh: ["secscan/tools"] });
</script>

<template>
  <Remote v-slot="{}" :from="scanner" what="Security scanner" height="320px">
    <Figures>
      <Figure label="Apps scanned" :value="rows.filter((r) => r.enabled).length" :of="rows.length" />
      <Figure label="Open issues" :value="rows.reduce((n, r) => n + (r.open ?? 0), 0)" note="in every app" />
      <Figure label="High or critical" :value="worst" :tone="worst ? 'bad' : undefined" note="look at these first" />
      <Figure label="Engines" :value="engines.filter((e) => e.installed).length" :of="engines.length" note="installed" />
    </Figures>
    <Section title="Apps" description="Each one has its own schedule. Open an app to scan it now or to work through what was found." flush>
      <DataTable
        label="Security of each app"
        :rows="rows"
        :row-key="(r) => r.app"
        empty="No app on this server yet."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'grade', label: 'Grade' },
          { key: 'open', label: 'Open issues' },
          { key: 'last', label: 'Last scan', from: 'md' },
          { key: 'schedule', label: 'Scans', from: 'lg' },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" section="scanner" /></template>
        <template #grade="{ row }"><Status v-if="row.last" :tone="grade(row.last.grade)"><span class="font-semibold">{{ row.last.grade }}</span> <span class="text-muted-foreground">{{ row.last.score }} of 100</span></Status><span v-else class="text-faint">Not scanned</span></template>
        <template #open="{ row }"><span :class="row.open ? '' : 'text-faint'">{{ row.open ?? 0 }}</span><span v-if="bad(row)" class="text-destructive">, {{ bad(row) }} high or critical</span></template>
        <template #last="{ row }"><span class="text-muted-foreground">{{ row.last ? ago(row.last.at) : "-" }}</span></template>
        <template #schedule="{ row }"><span class="text-muted-foreground" :title="row.next ? `Next: ${row.next}` : undefined">{{ when(row) }}</span></template>
      </DataTable>
    </Section>
    <Section title="Engines" description="What a scan runs. A missing one is skipped, and the report says so." flush>
      <template #actions>
        <Button v-if="missingStandard" variant="outline" size="sm" :disabled="isBusy('secscan/tools')" @click="install('standard')"><Download /> Install the standard ones</Button>
        <Button v-if="missing.length" variant="outline" size="sm" :disabled="isBusy('secscan/tools')" @click="install('all')"><Download /> Install all</Button>
        <Button variant="outline" size="sm" :disabled="isBusy('secscan/tools')" @click="update"><RefreshCw /> Update them</Button>
      </template>
      <Remote v-slot="{ data }" :from="tools" what="Scan engines" height="200px" bare>
        <DataTable
          label="Scan engines"
          :rows="data.engines ?? []"
          :row-key="(e) => e.id"
          :columns="[
            { key: 'id', label: 'Engine', mono: true },
            { key: 'profile', label: 'Used by' },
            { key: 'installed', label: 'State' },
          ]"
        >
          <template #profile="{ row }"><span class="text-muted-foreground">{{ SCAN[row.profile ?? ""] ?? row.profile }}{{ row.only ? `, for ${row.only === "wordpress" ? "WordPress" : row.only} only` : "" }}</span></template>
          <template #installed="{ row }"><Status :tone="row.installed ? 'ok' : 'idle'">{{ row.installed ? "Installed" : "Missing" }}</Status></template>
        </DataTable>
      </Remote>
      <template #note>Installing all adds ZAP and the engines of the deep scan. A penetration test never runs by itself.</template>
    </Section>
    <Section title="WPScan" description="Checks the plugins and themes of WordPress against a list of known flaws. It needs a token of yours, free up to 25 requests a day.">
      <template #actions>
        <Button v-if="tools.data.value?.wpscan_token" variant="ghost" size="sm" :disabled="isBusy('secscan/wpscan')" @click="forgetToken">Remove token</Button>
        <Button variant="outline" size="sm" @click="(errors.clear(), (token = ''))">{{ tools.data.value?.wpscan_token ? "Replace token" : "Add token" }}</Button>
      </template>
      <Status :tone="tools.data.value?.wpscan_token ? 'ok' : 'idle'">{{ tools.data.value?.wpscan_token ? "The token is set" : "No token yet" }}</Status>
    </Section>
    <FormDialog :open="token !== null" title="WPScan token" action="Save token" :busy="isBusy('secscan/wpscan')" :disabled="(token?.trim().length ?? 0) < 20" :errors="errors" @update:open="token = null" @submit="saveToken">
      <Field v-slot="{ id, invalid }" label="Token" hint="From your profile on wpscan.com. It goes to the server, and is not shown again." :error="errors.fields.value.token"><Input :id="id" :model-value="token ?? ''" type="password" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" @update:model-value="token = String($event)" /></Field>
      <p class="text-xs text-muted-foreground">{{ count(rows.filter((r) => r.kind === "wordpress").length, "WordPress app") }} on this server.</p>
    </FormDialog>
  </Remote>
</template>
