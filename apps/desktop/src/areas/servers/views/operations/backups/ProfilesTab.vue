<script setup lang="ts">
import { Lock, Pencil, Play, Plus } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { segment } from "../../../api";
import { coverage, keepsOf, lastRun, leavesOut, profileState, scheduleOf, takesOf, type Backups, type Profile } from "../../../lib/backups";
import AppLink from "../../../ui/AppLink.vue";
import Check from "../../../ui/Check.vue";
import DataTable from "../../../ui/DataTable.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions } from "../../../useServer";
import ProfileDialog from "./ProfileDialog.vue";

const props = defineProps<{ backups: Backups }>();
const { run, isBusy } = useActions();
const REFRESH = ["backups"];
const profiles = computed(() => props.backups.profiles ?? []);
const editing = ref<Profile | "new" | null>(null);

const start = (p: Profile): void =>
  void run("backups/run", (api) => api.post("/backups/run", { profile: p.name }), { label: `Run ${p.name}`, done: `${p.name} is running on the server`, refresh: REFRESH });
const startAll = (): void =>
  void run("backups/run", (api) => api.post("/backups/run"), {
    label: "Run every profile",
    confirm: { title: "Run every profile that is on?", body: "Each one starts now on the server and goes on by itself.", action: "Run all", calm: true, icon: Play },
    done: "Every profile is running on the server",
    refresh: REFRESH,
  });
const verify = (p: Profile): void => void run("backups/verify", (api) => api.post("/backups/verify", { profile: p.name }), { label: `Check the newest run of ${p.name}`, refresh: REFRESH });
const toggle = (p: Profile): void =>
  void run("backups/profiles", (api) => api.post(`/backups/profiles/${segment(p.name)}/${p.enabled ? "disable" : "enable"}`), {
    label: `Turn ${p.name} ${p.enabled ? "off" : "on"}`,
    confirm: p.enabled ? { title: `Turn ${p.name} off?`, body: "It leaves the schedule. What it has stored stays.", action: "Turn off" } : undefined,
    done: p.enabled ? `${p.name} is off` : `${p.name} is back on its schedule`,
    refresh: REFRESH,
  });
const remove = (p: Profile): void =>
  void run("backups/profiles", (api) => api.delete(`/backups/profiles/${segment(p.name)}`), {
    label: `Delete the profile ${p.name}`,
    confirm: { title: `Delete the profile ${p.name}?`, body: "What it has stored stays on every destination. What only it was taking is no longer backed up.", action: "Delete profile", name: p.name },
    done: `Profile ${p.name} deleted`,
    refresh: REFRESH,
  });

const rows = computed(() => coverage(props.backups));
const bare = computed(() => rows.value.filter((r) => r.bare).length);
const find = ref("");
const onlyBare = ref(false);
const shown = computed(() => rows.value.filter((r) => (!onlyBare.value || r.bare) && r.name.toLowerCase().includes(find.value.trim().toLowerCase())));
</script>

<template>
  <Section title="Profiles" description="Each one says what is taken, how often, where it goes and how long it is kept." flush>
    <template #actions>
      <Button v-if="profiles.filter((p) => p.enabled).length > 1" variant="outline" size="sm" :disabled="isBusy('backups/run')" @click="startAll"><Play /> Run all</Button>
      <Button size="sm" @click="editing = 'new'"><Plus /> New profile</Button>
    </template>
    <DataTable
      label="Backup profiles"
      :rows="profiles"
      :row-key="(p) => p.name"
      :dim="(p) => !p.enabled"
      empty="No profile yet: nothing is backed up."
      :columns="[
        { key: 'name', label: 'Profile' },
        { key: 'takes', label: 'Takes' },
        { key: 'when', label: 'When', class: 'min-w-[8.5rem]' },
        { key: 'where', label: 'Goes to', from: 'lg' },
        { key: 'last', label: 'Last run', class: 'min-w-[8rem]' },
        { key: 'actions', label: '', align: 'right', class: 'w-32' },
      ]"
    >
      <template #name="{ row }"><span class="block font-medium">{{ row.name }}</span><Status class="mt-0.5 text-xs" :tone="profileState(row).tone" :busy="profileState(row).busy">{{ profileState(row).word }}</Status></template>
      <template #takes="{ row }"><span class="block max-w-[34ch]">{{ takesOf(row) }}</span><span v-if="leavesOut(row)" class="line-clamp-2 max-w-[34ch] text-xs text-muted-foreground" :title="leavesOut(row)">{{ leavesOut(row) }}</span></template>
      <template #when="{ row }"><span class="block" :title="row.cron">{{ scheduleOf(row) }}</span><span class="block text-xs text-muted-foreground">Keeps {{ keepsOf(row).toLowerCase() }}</span></template>
      <template #where="{ row }"><span class="block">{{ (row.destinations ?? []).join(", ") }}</span><span v-if="row.encrypt" class="flex items-center gap-1 text-xs text-muted-foreground"><Lock class="size-3" aria-hidden="true" /> encrypted</span></template>
      <template #last="{ row }"><span class="block">{{ lastRun(row) }}</span><span v-if="row.last?.status === 'error'" class="line-clamp-2 max-w-[30ch] text-xs text-destructive" :title="row.last.detail">{{ row.last.detail || "It failed" }}</span></template>
      <template #actions="{ row }">
        <span class="inline-flex items-center gap-1">
          <Button variant="outline" size="sm" :disabled="row.running || isBusy('backups/run')" @click="start(row)"><Play /> Run</Button>
          <RowMenu
            :name="row.name"
            :busy="isBusy('backups/profiles')"
            :actions="[
              { label: 'Edit', icon: Pencil, run: () => (editing = row) },
              { label: 'Check that its newest run opens', run: () => verify(row) },
              { label: row.enabled ? 'Turn off' : 'Turn on', run: () => toggle(row) },
              { label: 'Delete', danger: true, run: () => remove(row) },
            ]"
          />
        </span>
      </template>
    </DataTable>
  </Section>
  <Section title="What is backed up" description="Every app and database of the server, and the profiles that take it." :count="rows.length" flush>
    <template #actions><Input v-if="rows.length > 8" v-model="find" class="h-8 w-48 text-[13px]" placeholder="Find an app or a database" aria-label="Find an app or a database" /></template>
    <div v-if="bare" class="border-b px-5 py-2.5"><Check v-model="onlyBare" :label="`Only what no profile takes (${bare})`" /></div>
    <DataTable
      label="What is backed up"
      :rows="shown"
      :row-key="(r) => r.key"
      :empty="rows.length ? 'Nothing matches.' : 'No app and no database on this server yet.'"
      :columns="[
        { key: 'name', label: 'Name' },
        { key: 'kind', label: 'What' },
        { key: 'by', label: 'Taken by' },
      ]"
    >
      <template #name="{ row }"><AppLink v-if="row.app" :app="row.name" /><span v-else class="font-mono text-[12.5px]">{{ row.name }}</span></template>
      <template #kind="{ row }"><span class="text-muted-foreground">{{ row.kind }}</span></template>
      <template #by="{ row }">
        <Status v-if="row.bare" tone="warn">Not backed up</Status>
        <span v-for="p in row.by" :key="p.name" class="mr-3" :class="p.on ? '' : 'text-faint line-through'" :title="p.on ? undefined : 'This profile is off'">{{ p.name }}</span>
      </template>
    </DataTable>
  </Section>
  <ProfileDialog v-if="editing" :backups="backups" :profile="editing === 'new' ? null : editing" @close="editing = null" />
</template>
