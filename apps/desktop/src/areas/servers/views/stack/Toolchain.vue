<script setup lang="ts">
import { ArrowUpCircle, Download, Eraser, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { segment } from "../../api";
import AppLink from "../../ui/AppLink.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import { useActions, useServerData } from "../../useServer";

/** Rust or Go: what the apps written in it are compiled with. */
const props = defineProps<{ kind: "rust" | "go" }>();

interface Compiled {
  app: string;
  toolchain?: string | null;
  built_with?: string | null;
  queue?: boolean;
  scheduler?: boolean;
  ssr?: boolean;
  reverb?: boolean;
}
interface Chain {
  installed: boolean;
  version?: string | null;
  cargo?: string | null;
  min_version?: string | null;
  meets_minimum?: boolean;
  toolchains?: { name: string; apps?: string[] }[];
  apps?: Compiled[];
}

const language = props.kind === "rust" ? "Rust" : "Go";
const chain = useServerData(props.kind, (api) => api.get<Chain>(`/${props.kind}`));
const { run, isBusy } = useActions();
const busy = computed(() => isBusy(props.kind));
/** Cipi removes the unused toolchains of Rust; those of Go go with their app. */
const unused = computed(() => (props.kind === "rust" ? (chain.data.value?.toolchains ?? []).filter((t) => !(t.apps ?? []).length) : []));
const beside = (app: Compiled): string =>
  [app.queue && "Queue worker", app.scheduler && "Scheduler", app.ssr && "Inertia SSR", app.reverb && "Reverb"].filter(Boolean).join(", ") || "Nothing";

function act(action: "install" | "update" | "prune"): void {
  const LABEL = { install: `Install ${language}`, update: `Update ${language}`, prune: "Remove unused toolchains" };
  void run(props.kind, (api) => api.post(`/${props.kind}/${action}`), {
    label: LABEL[action],
    confirm:
      action === "update"
        ? { title: `Update ${language} to the latest stable?`, body: "Nothing restarts: an app keeps the binary it has until its next deploy.", action: `Update ${language}`, calm: true, icon: ArrowUpCircle }
        : action === "prune"
          ? { title: "Remove the toolchains nobody uses?", body: `${unused.value.map((t) => t.name).join(", ")}: no app builds with them.`, action: "Remove unused", icon: Trash2 }
          : undefined,
    refresh: [props.kind],
  });
}

const clean = (app: string): void =>
  void run(props.kind, (api) => api.post(`/apps/${segment(app)}/${props.kind}/clean`), {
    label: `Clean the build cache of ${app}`,
    confirm: { title: `Clean the build cache of ${app}?`, body: "Its next deploy compiles everything again, which takes several minutes.", action: "Clean cache", icon: Eraser },
    done: "Build cache cleaned",
    refresh: [props.kind],
  });
</script>

<template>
  <Remote v-slot="{ data }" :from="chain" :what="language" optional>
    <Section
      :title="language"
      :description="
        kind === 'rust'
          ? 'What Laravel Rust apps are compiled with. A repository may pin a toolchain of its own with rust-toolchain.toml.'
          : 'What Laravel Go apps are compiled with. A go.mod that asks for a newer Go gets it, for that app alone.'
      "
      flush
    >
      <template #actions>
        <Button v-if="!data.installed" variant="outline" size="sm" :disabled="busy" @click="act('install')"><Download /> Install {{ language }}</Button>
        <template v-else>
          <Button v-if="unused.length" variant="outline" size="sm" :disabled="busy" @click="act('prune')"><Trash2 /> Remove unused</Button>
          <Button variant="outline" size="sm" :disabled="busy" @click="act('update')"><ArrowUpCircle /> Update</Button>
        </template>
      </template>
      <p v-if="!data.installed" class="px-5 py-4 text-[13px] text-muted-foreground">Not installed. It comes by itself with the first Laravel {{ language }} app.</p>
      <template v-else>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 text-[13px]">
          <span class="font-medium">{{ language }} <span class="font-mono text-[12.5px]">{{ data.version ?? "-" }}</span></span>
          <span class="text-muted-foreground">Stable</span>
          <span v-for="t in data.toolchains ?? []" :key="t.name" class="text-muted-foreground">
            <span class="font-mono text-[12.5px]">{{ t.name }}</span> {{ (t.apps ?? []).length ? `for ${(t.apps ?? []).join(", ")}` : "unused" }}
          </span>
        </div>
        <InfoBanner v-if="data.meets_minimum === false && data.min_version" variant="warning" class="mx-5 mb-4">Laravel {{ language }} needs {{ language }} {{ data.min_version }} or later. Update it.</InfoBanner>
        <div v-if="data.apps?.length" class="border-t">
          <DataTable
            :label="`Apps compiled with ${language}`"
            :rows="data.apps"
            :row-key="(a) => a.app"
            :columns="[
              { key: 'app', label: 'App' },
              { key: 'with', label: 'Compiled with', mono: true },
              { key: 'beside', label: 'Runs beside it', from: 'md' },
              { key: 'actions', label: '', align: 'right' },
            ]"
          >
            <template #app="{ row }"><AppLink :app="row.app" /></template>
            <template #with="{ row }">{{ kind === "rust" ? (row.toolchain ?? "stable") : (row.built_with ?? "Not deployed yet") }}</template>
            <template #beside="{ row }"><span class="text-muted-foreground">{{ beside(row) }}</span></template>
            <template #actions="{ row }"><Button variant="ghost" size="sm" :disabled="busy" @click="clean(row.app)"><Eraser /> Clean build cache</Button></template>
          </DataTable>
        </div>
      </template>
    </Section>
  </Remote>
</template>
