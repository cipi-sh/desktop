<script setup lang="ts">
import { CloudUpload } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import type { Backups } from "../../lib/backups";
import { count } from "../../lib/format";
import { useIntervalFn } from "../../lib/interval";
import PageTabs from "../../ui/PageTabs.vue";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useActions, useServerData } from "../../useServer";
import { useTab } from "../../useTab";
import DestinationsTab from "./backups/DestinationsTab.vue";
import ProfilesTab from "./backups/ProfilesTab.vue";
import RunsTab from "./backups/RunsTab.vue";

const backups = useServerData("backups", (api) => api.get<Backups>("/backups"));
const tab = useTab(["profiles", "runs", "destinations"]);
const { run, isBusy } = useActions();
const configured = computed(() => backups.data.value?.configured === true);
const destinations = computed(() => backups.data.value?.destinations ?? []);
const onlyHere = computed(() => configured.value && destinations.value.every((d) => d.type === "local"));
const bare = computed(() => {
  const u = backups.data.value?.uncovered;
  const parts = [u?.apps?.length ? `the files of ${count(u.apps.length, "app")}` : "", u?.databases?.length ? count(u.databases.length, "database") : ""].filter(Boolean);
  return parts.join(" and ");
});

useIntervalFn(() => {
  if (backups.data.value?.profiles?.some((p) => p.running)) void backups.refresh();
}, 10_000);
const setUp = (): void => void run("backups/setup", (api) => api.put("/backups/config"), { label: "Set up backups", done: "Backups are set up: every app and database, every night, kept on this server", refresh: ["backups"] });
</script>

<template>
  <ServerPage title="Backups" :refreshing="backups.refreshing.value" @refresh="backups.refresh()">
    <template v-if="configured" #tabs>
      <PageTabs
        v-model="tab"
        label="Backups"
        :tabs="[
          { value: 'profiles', label: 'Profiles', count: backups.data.value?.profiles?.length },
          { value: 'runs', label: 'Stored runs' },
          { value: 'destinations', label: 'Destinations', count: destinations.length },
        ]"
      />
    </template>
    <Remote v-slot="{ data }" :from="backups" what="Backups" height="320px">
      <EmptyState v-if="!data.configured" :icon="CloudUpload" title="No backups on this server yet" description="Setting them up starts a nightly profile that takes every app and every database, and keeps them here for 28 days. Then add a bucket or an SFTP server, so that a copy outlives the server.">
        <Button :disabled="isBusy('backups/setup')" @click="setUp">Set up backups</Button>
      </EmptyState>
      <template v-else>
        <div v-if="(bare && tab === 'profiles') || onlyHere" class="space-y-2">
          <InfoBanner v-if="bare && tab === 'profiles'" variant="warning">Not in any profile that is on: {{ bare }}. They are at the top of the list below.</InfoBanner>
          <InfoBanner v-if="onlyHere" variant="warning">
            Every copy is on this server, and is lost with it. Add a bucket or an SFTP server, and send the profiles there too.
            <button v-if="tab !== 'destinations'" type="button" class="font-medium underline underline-offset-4" @click="tab = 'destinations'">Add a destination</button>
          </InfoBanner>
        </div>
        <ProfilesTab v-if="tab === 'profiles'" :backups="data" />
        <RunsTab v-else-if="tab === 'runs'" :backups="data" />
        <DestinationsTab v-else :backups="data" />
      </template>
    </Remote>
  </ServerPage>
</template>
