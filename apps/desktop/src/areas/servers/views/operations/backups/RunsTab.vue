<script setup lang="ts">
import { Eye, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";

import { runDate, type Backups } from "../../../lib/backups";
import { count } from "../../../lib/format";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import { useActions, useServerData } from "../../../useServer";

interface Runs {
  profiles?: Record<string, { run: string; destinations?: string[] }[]>;
  errors?: string[];
}
/** What every destination holds. The server asks each bucket, so it takes a while. */
const props = defineProps<{ backups: Backups }>();
const runs = useServerData("backups/runs", (api) => api.get<Runs>("/backups/runs", { timeout: 120 }));
const { run, isBusy } = useActions();
const SOME = 30;
const profile = ref("");
const all = ref(false);
const rows = computed(() =>
  Object.entries(runs.data.value?.profiles ?? {})
    .filter(([name]) => !profile.value || name === profile.value)
    .flatMap(([name, list]) => list.map((r) => ({ key: `${name}/${r.run}`, profile: name, run: r.run, destinations: r.destinations ?? [] })))
    .sort((a, b) => b.run.localeCompare(a.run)),
);
const names = computed(() => [...new Set([...(props.backups.profiles ?? []).map((p) => p.name), ...Object.keys(runs.data.value?.profiles ?? {})])]);
const prune = (dry: boolean): void =>
  void run("backups/prune", (api) => api.post("/backups/prune", { ...(profile.value ? { profile: profile.value } : {}), dry_run: dry }), {
    label: dry ? "See what would be deleted" : "Delete the runs that are too old",
    confirm: dry ? undefined : { title: `Delete the runs that ${profile.value || "the profiles"} no longer ${profile.value ? "keeps" : "keep"}?`, body: "They go from every destination and cannot be brought back. It happens by itself after every run too. To see them first, use the preview.", action: "Delete old runs", icon: Trash2 },
    show: dry,
    refresh: ["backups/runs"],
  });
</script>

<template>
  <Section title="Stored runs" description="What each destination holds now. The runs a profile no longer keeps are deleted after each run, or now." flush>
    <template #actions>
      <Button variant="outline" size="sm" :disabled="isBusy('backups/prune')" @click="prune(true)"><Eye /> Preview the clean-up</Button>
      <Button variant="outline" size="sm" :disabled="isBusy('backups/prune')" @click="prune(false)"><Trash2 /> Clean up now</Button>
    </template>
    <div class="flex items-center gap-3 border-b px-5 py-2.5">
      <Select v-model="profile" aria-label="Profile" :options="[{ value: '', label: 'Every profile' }, ...names.map((n) => ({ value: n, label: n }))]" />
      <span class="flex-1 text-[13px] text-muted-foreground">{{ runs.data.value ? count(rows.length, "run") : "Asking every destination. This takes a few seconds." }}</span>
      <Button variant="ghost" size="sm" :disabled="runs.refreshing.value || runs.loading.value" @click="runs.refresh()"><RefreshCw :class="runs.refreshing.value ? 'animate-spin' : ''" /> Ask again</Button>
    </div>
    <Remote v-slot="{ data }" :from="runs" what="Stored runs" height="260px" bare>
      <InfoBanner v-for="e in data.errors ?? []" :key="e" class="m-3" variant="warning">{{ e }}</InfoBanner>
      <DataTable
        label="Stored runs"
        :rows="all ? rows : rows.slice(0, SOME)"
        :row-key="(r) => r.key"
        empty="Nothing is stored yet."
        :columns="[
          { key: 'run', label: 'Run' },
          { key: 'profile', label: 'Profile' },
          { key: 'destinations', label: 'Kept in' },
          { key: 'fetch', label: 'Fetch it, on the server', from: 'lg' },
        ]"
      >
        <template #run="{ row }"><span class="font-medium">{{ runDate(row.run) }}</span><span class="ml-3 font-mono text-xs text-faint">{{ row.run }}</span></template>
        <template #destinations="{ row }"><span class="text-muted-foreground">{{ row.destinations.join(", ") }}</span></template>
        <template #fetch="{ row }"><CopyText :value="`sudo cipi backup fetch ${row.profile} ${row.run}`" label="command" /></template>
      </DataTable>
      <button v-if="rows.length > SOME" type="button" class="w-full border-t px-5 py-2.5 text-left text-[13px] text-brand hover:underline" @click="all = !all">{{ all ? "Show the newest only" : `Show all ${rows.length}` }}</button>
    </Remote>
    <template #note>Downloading and restoring a run is done on the server, where it cannot be sent to the wrong place.</template>
  </Section>
</template>
