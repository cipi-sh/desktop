<script setup lang="ts">
import { ChevronDown, FileText, RotateCcw } from "lucide-vue-next";
import { computed, ref, shallowRef, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../../../api";
import { ago, duration, fullDate } from "../../../lib/format";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import Terminal from "../../../ui/Terminal.vue";
import { useServer, useServerData } from "../../../useServer";
import { triggerLabel } from "../app";
import { useApp } from "../useApp";
import { useAppActions } from "../useAppActions";
import { useStored } from "../../../useStored";
import { useDeploy } from "./data";
import { deploysOf, match, partsOf, times, type AuditRecord, type Deploy, type Run } from "./log";

/** Every deploy, whoever started it: from the server's ledger, with the times
 *  its log knows. */
const props = defineProps<{ /** The server can say more while it deploys. */ verbose: boolean }>();
const { api } = useServer();
const { app, name, path, data } = useApp();
const { active } = useDeploy(name);
const { deploy, rollback, isBusy } = useAppActions();

const days = useStored("deploy.days", "90");
const PERIODS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "A year" },
];
const runs = useServerData<{ runs?: Run[] }>(data("deploy/runs"), (api) => api.get(path("deploy", "history"), { query: { limit: 100 } }));
const audit = useServerData<{ records?: AuditRecord[]; none?: boolean }>(data("deploy/audit"), async (api) => {
  try {
    return await api.get(path("deploy", "audit"), { query: { days: days.value } });
  } catch (e) {
    const error = toServerError(e);
    // Without a ledger the log still tells most of it.
    if (error.unsupported || error.status === 503) return { none: true };
    throw e;
  }
});
watch(days, () => void audit.refresh({ force: true }));

const since = computed(() => Date.now() - Number(days.value) * 86_400_000);
const rows = computed(() => {
  const all = deploysOf(audit.data.value?.none ? null : (audit.data.value?.records ?? []), runs.data.value?.runs ?? []);
  return all.filter((row) => !row.at || new Date(row.at).getTime() >= since.value);
});
const more = ref(false);
const shown = computed(() => (more.value ? rows.value : rows.value.slice(0, 12)));
const took = computed(() => times(rows.value));
const previous = computed(() => rows.value.slice(rows.value.findIndex((row) => row.live) + 1).find((row) => row.event !== "failed" && row.release)?.release ?? null);
const busy = computed(() => active.value || isBusy(`deploy/${name}`));

const SAID: Record<Deploy["event"], { tone: Tone; word: (row: Deploy) => string }> = {
  published: { tone: "ok", word: (row) => (row.live ? "Live" : "Deployed") },
  failed: { tone: "bad", word: () => "Failed" },
  rollback: { tone: "warn", word: (row) => (row.live ? "Rolled back, live" : "Rolled back") },
};
const who = (row: Deploy): string => {
  const how = row.trigger ? triggerLabel(row.trigger) : row.origin;
  const said = how ? `Started by ${how}` : "";
  return [said, row.by ? (said ? `, ${row.by}` : `Started by ${row.by}`) : ""].join("");
};
const LEVELS = [
  { verbose: 1, flag: "-v", label: "Each command as it runs" },
  { verbose: 2, flag: "-vv", label: "And what it prints" },
  { verbose: 3, flag: "-vvv", label: "Everything" },
];
const back = (body = {}): Promise<void> =>
  rollback(app.value, previous.value ? `Visitors get release ${previous.value} again, which is still on the server.` : "Visitors get the release before the live one again.", body);

const opened = shallowRef<Deploy | null>(null);
const last = shallowRef<Deploy | null>(null);
const lines = ref<string[] | null>(null);
const problem = ref<string | null>(null);
/** The log is one file that starts over each night: this looks for the part
 *  of one deploy in its last two thousand lines. */
async function read(row: Deploy): Promise<void> {
  opened.value = last.value = row;
  lines.value = null;
  problem.value = null;
  const records = rows.value.map(({ record }) => record);
  let log: string[] = [];
  try {
    for (const page of [1, 2]) {
      const found = await api.get<{ files?: { lines?: string[]; total_pages?: number }[] }>(path("logs"), { query: { type: "deploy", per_page: 1000, page } });
      const file = found.files?.[0];
      log = [...(file?.lines ?? []), ...log];
      const parts = partsOf(log);
      const part = parts[match(records, parts).get(rows.value.findIndex(({ key }) => key === row.key)) ?? -1];
      if (opened.value !== row) return;
      if (part) {
        lines.value = log.slice(part.from, part.to + 1);
        return;
      }
      if ((file?.total_pages ?? 1) <= page) break;
    }
    problem.value = "The server no longer has the output of this deploy. Its deploy log starts over every night.";
  } catch (e) {
    problem.value = toServerError(e).message;
  }
}
</script>

<template>
  <Section title="History" :description="took ? `The last one took ${duration(took.last)}${took.count > 1 ? `, ${duration(took.average)} on average` : ''}.` : undefined" flush>
    <template #actions>
      <Select v-model="days" class="h-8 w-28 text-xs" :options="PERIODS" aria-label="Period" />
      <DropdownMenu v-if="props.verbose">
        <DropdownMenuTrigger as-child><Button variant="outline" size="sm" :disabled="busy">Deploy with more output <ChevronDown /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="min-w-[250px]">
          <p class="px-2.5 pb-1 pt-1.5 text-xs text-muted-foreground">To find where a deploy waits</p>
          <DropdownMenuItem v-for="level in LEVELS" :key="level.verbose" @select="deploy(name, { verbose: level.verbose })">{{ level.label }} <code class="ml-auto pl-4 font-mono text-xs text-muted-foreground">{{ level.flag }}</code></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="outline" size="sm" :disabled="busy || rows.length === 0" @click="back()"><RotateCcw /> Roll back</Button>
    </template>
    <Remote :from="audit" what="The deploys" height="12rem" bare>
      <p v-if="rows.length === 0" class="px-5 py-6 text-[13px] text-muted-foreground">{{ days === "365" ? "No deploys yet. The first one shows here with who started it, how long it took and its output." : "No deploys in this period." }}</p>
      <ul v-else>
        <li v-for="row in shown" :key="row.key" class="flex min-h-[60px] items-center gap-4 border-b px-5 py-2.5 text-[13px] last:border-b-0">
          <Status class="w-24 shrink-0 lg:w-36" :tone="SAID[row.event].tone">{{ SAID[row.event].word(row) }}</Status>
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium" :title="row.subject || undefined">{{ row.subject || (row.release ? `Release ${row.release}` : "Release unknown") }}</p>
            <p class="mt-0.5 flex min-w-0 gap-x-2 text-xs text-muted-foreground">
              <span class="shrink-0 font-mono">{{ [row.subject && row.release ? `#${row.release}` : "", row.commit].filter(Boolean).join(" ") }}</span>
              <span class="truncate" :title="row.claimed || row.ip || undefined">{{ who(row) }}<span v-if="row.ip" class="ml-1.5 font-mono">{{ row.ip }}</span></span>
            </p>
          </div>
          <span class="hidden w-12 shrink-0 text-right tabular-nums text-muted-foreground sm:block lg:w-16">{{ row.took === null ? "" : duration(row.took) }}</span>
          <span class="w-24 shrink-0 text-right text-muted-foreground" :title="fullDate(row.at)">{{ row.at ? ago(row.at) : "" }}</span>
          <Button variant="ghost" size="icon" class="size-8 shrink-0 text-muted-foreground" :aria-label="`Output of release ${row.release}`" title="Read its output" @click="read(row)"><FileText /></Button>
        </li>
      </ul>
      <button v-if="rows.length > 12" type="button" class="w-full border-t px-5 py-2.5 text-left text-[13px] text-muted-foreground hover:bg-secondary hover:text-foreground" @click="more = !more">{{ more ? "Show fewer" : `Show all ${rows.length}` }}</button>
    </Remote>
  </Section>

  <DialogFrame v-if="last" :open="opened !== null" :title="`${last.event === 'rollback' ? 'Rollback to' : 'Deploy of'} release ${last.release}`" width="xl" @update:open="(open) => !open && (opened = null)">
    <div class="space-y-4">
      <div class="flex items-center gap-4 text-[13px] text-muted-foreground">
        <Status :tone="SAID[last.event].tone">{{ SAID[last.event].word(last) }}</Status>
        <span>{{ fullDate(last.at) }}</span>
        <span class="ml-auto truncate">{{ who(last) }}</span>
      </div>
      <InfoBanner v-if="problem">{{ problem }}</InfoBanner>
      <Terminal v-else-if="lines" :lines="lines" :title="last.subject || 'deploy.log'" height="min(28rem, 50vh)" :file="`${name}-release-${last.release}.log`" />
      <div v-else class="terminal flex h-40 items-center justify-center border border-[#232d27]"><Spinner class="size-5" /></div>
    </div>
    <template #footer><Button variant="outline" @click="opened = null">Close</Button></template>
  </DialogFrame>
</template>
