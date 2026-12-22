<script setup lang="ts">
import { RotateCcw } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";

import { ago, moment, size } from "../../../../lib/format";
import Remote from "../../../../ui/Remote.vue";
import Section from "../../../../ui/Section.vue";
import { useActions, useServerData } from "../../../../useServer";
import { useApp } from "../../useApp";
import { whatWord, type Snapshot } from "./read";

/** What was kept before each update, to go back to. */
defineProps<{ may: boolean; busy: boolean; job: string; refresh: readonly string[] }>();
const { name, path, data } = useApp();
const { run } = useActions();
const from = useServerData<Snapshot[]>(data("wordpress/snapshots"), async (api) => (await api.get<Snapshot[] | null>(path("wordpress", "snapshots"))) ?? []);

const back = (snapshot: Snapshot, job: string, refresh: readonly string[]): Promise<boolean> =>
  run(job, (api) => api.post(path("wordpress", "rollback"), { snapshot: snapshot.id }), {
    label: `Put ${name} back as it was on ${moment(snapshot.at)}`,
    done: `${name} is as it was on ${moment(snapshot.at)}`,
    refresh,
    confirm: {
      title: `Go back to ${moment(snapshot.at)}?`,
      body: `The database and the files of the snapshot are put back. What was written to the database of ${name} since then is lost: orders, comments, posts.`,
      action: "Go back to it",
      icon: RotateCcw,
    },
  });
</script>

<template>
  <Section title="Snapshots" description="Taken before every update: the database, and the files it touched. The last five are kept." flush>
    <Remote v-slot="{ data: snapshots }" :from="from" what="The snapshots" height="120px" bare>
      <p v-if="!snapshots.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">None yet. The first is taken before the first update.</p>
      <ul v-else class="divide-y">
        <li v-for="snapshot in snapshots" :key="snapshot.id" class="flex items-center gap-4 px-5 py-2 text-[13px]">
          <span class="w-28 shrink-0" :title="snapshot.id">{{ moment(snapshot.at) }}<span class="block text-xs text-muted-foreground">{{ ago(snapshot.at) }}</span></span>
          <span class="min-w-0 flex-1">Before an update of {{ whatWord(snapshot.what) }}<span class="block truncate text-xs text-muted-foreground" :title="snapshot.paths?.join(' ')">WordPress {{ snapshot.version }}, {{ snapshot.paths?.join(", ") }}</span></span>
          <span class="tnum hidden shrink-0 text-right text-xs text-muted-foreground lg:block">database {{ size(snapshot.db_bytes) }}<span class="block">files {{ size(snapshot.files_bytes) }}</span></span>
          <Button v-if="may" variant="ghost" size="sm" class="-mr-3" :disabled="busy" :aria-label="`Go back to the snapshot of ${moment(snapshot.at)}`" @click="back(snapshot, job, refresh)">Go back</Button>
        </li>
      </ul>
    </Remote>
  </Section>
</template>
