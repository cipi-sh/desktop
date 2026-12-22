<script setup lang="ts">
import { ChevronDown, Power, Radar, ScanSearch } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Spinner from "@/components/ui/Spinner.vue";

import { ago, moment } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import PageTabs from "../../../ui/PageTabs.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";
import { useTab } from "../../../useTab";
import { useApp } from "../useApp";
import SetUp from "./parts/SetUp.vue";
import ServerLink from "./parts/ServerLink.vue";
import IssueList from "./scanner/IssueList.vue";
import { DEPTHS, gradeTone, settingsOf, timeProblem, toSend, whenItScans, type Scanner } from "./scanner/read";
import ReportList from "./scanner/ReportList.vue";
import SettingsForm from "./scanner/SettingsForm.vue";

/** What is exposed, outdated or misconfigured in the app: found by scans, kept as issues until fixed. */
const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const from = useServerData<Scanner>(data("secscan"), (api) => api.get(path("secscan")));
const tools = useServerData<{ engines?: { id: string; installed: boolean }[] }>("secscan/tools", (api) => api.get("/secscan/tools"));
const live = computed(() => from.data.value ?? {});
const engines = computed(() => (tools.data.value?.engines ?? []).filter((e) => e.installed).map((e) => e.id));
const everything = [data("secscan"), data("secscan/issues"), data("secscan/reports"), "secscan"];

const route = useRoute();
const tab = useTab(["issues", "reports", "settings"]);
const tabs = computed(() => [
  { value: "issues" as const, label: "Issues", count: live.value.by_status ? (live.value.by_status.open ?? 0) + (live.value.by_status.ack ?? 0) : (live.value.open ?? 0), alert: !!(live.value.counts?.critical || live.value.counts?.high) },
  { value: "reports" as const, label: "Reports" },
  ...(live.value.enabled ? [{ value: "settings" as const, label: "Settings" }] : []),
]);
/** A report brings its own figures. */
const reading = computed(() => tab.value === "reports" && !!route.query.report);
/** An app that was scanned once keeps its issues and reports, also while the scanner is off. */
const known = computed(() => !!live.value.last || !!live.value.open);

const form = ref(settingsOf({}));
watch(live, (next) => (form.value = settingsOf(next)), { immediate: true });
const changed = computed(() => JSON.stringify(form.value) !== JSON.stringify(settingsOf(live.value)));
const invalid = computed(() => form.value.schedule !== "off" && !!timeProblem(form.value.at));
const saving = computed(() => isBusy(data("secscan")));
const turnOn = (): Promise<boolean> => run(data("secscan"), (api) => api.post(path("secscan"), toSend(form.value)), { label: `Turn the scanner on for ${name}`, done: "The scanner is on", refresh: everything });
const save = (): Promise<boolean> => run(data("secscan"), (api) => api.put(path("secscan"), { settings: toSend(form.value) }), { label: "Save when it scans", done: "Saved", refresh: [data("secscan")] });

const turningOff = ref(false);
const purge = ref(false);
const turnOff = (): Promise<boolean> =>
  run(data("secscan"), (api) => api.delete(path("secscan"), { query: { purge: purge.value || undefined } }), {
    label: `Turn the scanner off for ${name}`,
    done: "The scanner is off",
    refresh: everything,
    accepted: () => (turningOff.value = false),
  });

const scanning = computed(() => isBusy(data("secscan/scan")));
const zap = computed(() => engines.value.includes("zap"));
const scan = (profile: string): Promise<boolean> =>
  run(data("secscan/scan"), (api) => api.post(path("secscan", "scan"), { profile, ...(profile === "pentest" ? { pentest_confirmed: true } : {}) }), {
    label: `Scan ${name}`,
    done: `${name} was scanned`,
    refresh: everything,
    confirm:
      profile === "pentest"
        ? {
            title: `Run a penetration test against ${name}?`,
            body: "It submits the app's forms and follows its links with made-up input: it can create records, send mail and trip rate limits. Run it on an app whose data may change, such as a staging copy.",
            action: "Start the test",
            icon: Radar,
          }
        : undefined,
  });
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from" what="The scanner" height="420px">
    <SetUp v-if="!read.enabled" :icon="ScanSearch" title="Find what is exposed, outdated or misconfigured">
      A scan looks at the app as a visitor would, from the server itself, and at its files. What it finds becomes an issue with a code, kept until it is fixed.
      <template #form><SettingsForm v-model="form" /></template>
      <template #action><Button variant="outline" :disabled="saving || invalid" @click="turnOn"><Spinner v-if="saving" class="size-4" />Turn the scanner on</Button></template>
    </SetUp>

    <template v-if="read.enabled || known">
      <Figures v-if="!reading">
        <Figure label="Score" :value="read.last?.grade ?? '-'" :tone="gradeTone(read.last?.grade)" :note="read.last ? `${read.last.score} of 100, ${ago(read.last.at)}` : 'No scan yet'" />
        <Figure label="Critical and high" :value="(read.counts?.critical ?? 0) + (read.counts?.high ?? 0)" :tone="read.counts?.critical || read.counts?.high ? 'bad' : undefined" :note="`${read.counts?.critical ?? 0} critical, ${read.counts?.high ?? 0} high`" />
        <Figure label="Medium and low" :value="(read.counts?.medium ?? 0) + (read.counts?.low ?? 0)" :note="`${read.counts?.medium ?? 0} medium, ${read.counts?.low ?? 0} low`" />
        <Figure label="Errors of the app" :value="read.errors === 'on' ? (read.errors_open ?? 0) : '-'" :tone="read.errors === 'on' && read.errors_open ? 'warn' : undefined" :note="read.errors === 'on' ? 'kinds still happening' : 'its logs are not read'" />
      </Figures>

      <div v-if="read.enabled" class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Status :tone="scanning ? 'warn' : 'ok'" :busy="scanning">{{ scanning ? "Scanning" : "On" }}</Status>
        <span class="min-w-0 flex-1 text-[13px] text-muted-foreground">{{ scanning ? "It goes on at the server. You can leave this page." : `${whenItScans(read)}${read.next ? `. Next: ${moment(read.next)}` : ""}` }}</span>
        <div class="flex">
          <Button variant="outline" size="sm" :disabled="scanning" @click="scan(read.profile ?? 'standard')"><Spinner v-if="scanning" class="size-4" /><Radar v-else /> Scan now</Button>
          <DropdownMenu>
            <DropdownMenuTrigger as-child><Button variant="outline" size="icon" class="-ml-px size-8" :disabled="scanning" aria-label="Scan at another depth"><ChevronDown /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="max-w-72">
              <DropdownMenuItem v-for="depth in DEPTHS" :key="depth.value" class="text-[13px]" @select="scan(depth.value)">{{ depth.label }}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem :disabled="!zap" @select="scan('pentest')">
                <span><span class="block text-[13px]">Penetration test</span><span class="block text-xs text-muted-foreground">{{ zap ? "Submits forms and changes data. Asks first." : "Needs ZAP on the server." }}</span></span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <RowMenu name="the scanner" :actions="[{ label: 'Turn the scanner off…', icon: Power, danger: true, run: () => ((purge = false), (turningOff = true)) }]" />
      </div>

      <PageTabs v-model="tab" class="!px-0" :tabs="tabs" label="Parts of the scanner" />
      <IssueList v-if="tab === 'issues'" :scanned="!!read.last" />
      <ReportList v-else-if="tab === 'reports'" />
      <Section v-else title="When it scans">
        <SettingsForm v-model="form" />
        <div class="mt-5 flex items-center gap-2">
          <Button variant="outline" :disabled="!changed || invalid || saving" @click="save"><Spinner v-if="saving" class="size-4" />Save</Button>
          <Button v-if="changed" variant="ghost" @click="form = settingsOf(live)">Discard</Button>
        </div>
        <template #note>
          {{ engines.length ? `Engines on this server: ${engines.join(", ")}.` : "No engine is on this server, so only Cipi's own checks run." }} <ServerLink to="protection?tab=scanner">Engines and the WPScan token</ServerLink>
        </template>
      </Section>
    </template>

    <FormDialog v-model:open="turningOff" :title="`Turn the scanner off for ${name}?`" action="Turn it off" danger :busy="saving" @submit="turnOff">
      <p class="text-[13px] leading-relaxed text-muted-foreground">It no longer scans by itself. Its reports and its issues are kept, unless you delete them now.</p>
      <Check v-model="purge" label="Delete its reports and its issues too" hint="This cannot be undone." />
    </FormDialog>
  </Remote>
</template>
