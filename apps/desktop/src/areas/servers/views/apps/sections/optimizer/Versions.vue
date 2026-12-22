<script setup lang="ts">
import { RotateCcw } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";

import { ago, count, fullDate } from "../../../../lib/format";
import Remote from "../../../../ui/Remote.vue";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { useActions, useServerData } from "../../../../useServer";
import { useApp } from "../../useApp";

/** Everything that was applied, to go back to. */
defineProps<{ busy: boolean; draft: boolean }>();
const emit = defineEmits<{ back: [] }>();
const { name, path, data } = useApp();
const { run } = useActions();
interface Version {
  version: number;
  applied_at: string;
  summary?: { rules?: number; redirects?: number };
}
const key = data("optimizer/versions");
const from = useServerData<{ current: number; versions: Version[] }>(key, (api) => api.get(path("optimizer", "versions")));

const back = (version: number, draft: boolean): Promise<boolean> =>
  run(`optimizer/${name}`, (api) => api.post(path("optimizer", "rollback"), { version }), {
    label: `Go back to version ${version} of ${name}'s rules`,
    done: `Version ${version} is live again`,
    refresh: [key, data("optimizer")],
    after: () => emit("back"),
    confirm: { title: `Go back to version ${version}?`, body: `Its rules are applied again, and written to optimizer.json in place of the ones there.${draft ? " What you changed here and did not apply is dropped." : ""}`, action: "Go back to it", icon: RotateCcw, calm: !draft },
  });
</script>

<template>
  <Section title="What was applied" description="Every version is kept, to go back to." flush>
    <Remote v-slot="{ data: read }" :from="from" what="The versions" height="160px" bare>
      <p v-if="!read.versions?.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">Nothing has been applied yet.</p>
      <ul v-else class="divide-y">
        <li v-for="version in read.versions" :key="version.version" class="flex h-12 items-center gap-4 px-5 text-[13px]">
          <span class="w-10 font-mono text-[12.5px] font-medium">v{{ version.version }}</span>
          <span class="w-32 text-muted-foreground" :title="fullDate(version.applied_at)">{{ ago(version.applied_at) }}</span>
          <span class="min-w-0 flex-1 truncate">{{ count(version.summary?.rules ?? 0, "rule") }}, {{ count(version.summary?.redirects ?? 0, "redirect") }}</span>
          <Status v-if="version.version === read.current" tone="ok">Live</Status>
          <Button v-else variant="ghost" size="sm" :disabled="busy" @click="back(version.version, draft)">Go back to it</Button>
        </li>
      </ul>
    </Remote>
  </Section>
</template>
