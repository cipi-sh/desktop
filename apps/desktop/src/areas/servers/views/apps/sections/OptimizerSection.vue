<script setup lang="ts">
import { FileCode2, Power, WandSparkles } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { ago, fullDate } from "../../../lib/format";
import FormDialog from "../../../ui/FormDialog.vue";
import PageTabs from "../../../ui/PageTabs.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import SaveBar from "../../../ui/SaveBar.vue";
import Status from "../../../ui/Status.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useDraft } from "../../../useDraft";
import { dataKey, useActions, useServer, useServerData } from "../../../useServer";
import { useTab } from "../../../useTab";
import { useApp } from "../useApp";
import Faster from "./optimizer/Faster.vue";
import Languages from "./optimizer/Languages.vue";
import PageRules from "./optimizer/PageRules.vue";
import Preview from "./optimizer/Preview.vue";
import Redirects from "./optimizer/Redirects.vue";
import { changedParts, cleanSource, countRules, readObject, sourceProblem, type Optimizer, type Source } from "./optimizer/rules";
import Versions from "./optimizer/Versions.vue";
import ServerLink from "./parts/ServerLink.vue";
import SetUp from "./parts/SetUp.vue";

/** What nginx changes in the app's pages. The whole file is one draft, tried on a page and then applied. */
const { name, path, data } = useApp();
const { id } = useServer();
const { run, isBusy } = useActions();

const from = useServerData<Optimizer>(data("optimizer"), (api) => api.get(path("optimizer")));
const source = computed<Source>(() => from.data.value?.source ?? { enabled: true, rules: [] });
const draft = useDraft<Source>(dataKey(id, data("optimizer-draft")), () => source.value);
const parts = computed(() => changedParts(source.value, draft.value.value));
const broken = ref(false);
const problem = computed(() => (broken.value ? "The JSON of the rule cannot be read" : sourceProblem(draft.value.value)));
const key = `optimizer/${name}`;
const busy = computed(() => isBusy(key));
const refresh = [data("optimizer"), data("optimizer/versions"), "optimizer"];

const tab = useTab(["rules", "redirects", "languages", "performance", "versions"]);
const tabs = computed(() => [
  { value: "rules" as const, label: "Page rules", count: countRules(draft.value.value.rules) },
  { value: "redirects" as const, label: "Redirects", count: draft.value.value.redirects?.length ?? 0 },
  { value: "languages" as const, label: "Languages", count: draft.value.value.translations?.languages?.length ?? 0 },
  { value: "performance" as const, label: "Performance" },
  { value: "versions" as const, label: "Versions" },
]);

const start = (): Promise<boolean> => run(key, (api) => api.post(path("optimizer", "init")), { label: `Start the Optimizer for ${name}`, refresh });
const apply = (): Promise<boolean> =>
  run(key, (api) => api.put(path("optimizer", "rules"), { rules: cleanSource(draft.value.value) }), { label: `Apply the Optimizer to ${name}`, done: "Applied", refresh, after: draft.discard });
const turn = (on: boolean): Promise<boolean> =>
  run(key, (api) => api.put(path("optimizer"), { enabled: on }), {
    label: `Turn the Optimizer ${on ? "on" : "off"} for ${name}`,
    done: `The Optimizer is ${on ? "on" : "off"}`,
    refresh,
    confirm: on
      ? undefined
      : { title: `Turn the Optimizer off for ${name}?`, body: "Visitors get the pages as the app makes them, and its redirects stop. The rules are kept, so it can be turned on again.", action: "Turn it off", icon: Power },
  });

const writing = ref(false);
const text = ref("");
const wrong = computed(() => {
  const read = readObject<Source>(text.value);
  return "problem" in read ? read.problem : null;
});
function openFile(): void {
  text.value = JSON.stringify(cleanSource(draft.value.value), null, 2);
  writing.value = true;
}
function take(): void {
  const read = readObject<Source>(text.value);
  if ("problem" in read) return;
  draft.replace(read.value);
  writing.value = false;
}
</script>

<template>
  <Remote v-slot="{ data: live }" :from="from" what="The Optimizer" height="420px">
    <SetUp
      v-if="!live.has_file && !parts.length"
      :icon="WandSparkles"
      title="Change pages on their way out"
      :points="['Titles, descriptions, headers, a text or an element, on the pages you name', 'Old addresses that lead to new ones', 'The site in other languages, a folder each', 'Images and scripts that no longer hold up the page']"
    >
      nginx can change what the app sends before a visitor gets it. The rules are one file in the app's home, optimizer.json. Nothing changes until you apply them, and every version can be taken back.
      <template #action><Button variant="outline" :disabled="busy" @click="start"><Spinner v-if="busy" class="size-4" />Start with a first rule</Button></template>
    </SetUp>
    <template v-else>
      <InfoBanner v-if="live.engine === false" variant="warning">
        The engine is not on this server, so only redirects and image copies work. Pages are changed once it is installed. <ServerLink to="traffic?tab=optimizer">Install it for the server</ServerLink>
      </InfoBanner>

      <div>
        <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Status :tone="live.enabled ? 'ok' : 'idle'" :busy="busy">{{ live.enabled ? "On" : "Off" }}</Status>
          <span class="min-w-0 flex-1 text-[13px] text-muted-foreground" :title="fullDate(live.applied_at)">{{ live.applied_at ? `Version ${live.version}, applied ${ago(live.applied_at)}` : "Nothing applied yet" }}</span>
          <Button variant="outline" size="sm" @click="openFile"><FileCode2 /> optimizer.json</Button>
          <Button v-if="live.applied_at && !live.enabled" variant="outline" size="sm" :disabled="busy" @click="turn(true)"><Power /> Turn on</Button>
          <RowMenu v-if="live.enabled" name="the Optimizer" :busy="busy" :actions="[{ label: 'Turn the Optimizer off', icon: Power, danger: true, run: () => turn(false) }]" />
        </div>
        <PageTabs v-model="tab" class="!px-0" :tabs="tabs" label="Parts of the Optimizer" />
      </div>

      <PageRules v-if="tab === 'rules'" :source="draft.value.value" @edit="draft.edit" @broken="broken = $event" />
      <Redirects v-else-if="tab === 'redirects'" :redirects="draft.value.value.redirects ?? []" @edit="draft.edit" />
      <Languages v-else-if="tab === 'languages'" :source="draft.value.value" :live="live" :busy="busy" @edit="draft.edit" @apply="apply" />
      <Faster v-else-if="tab === 'performance'" :source="draft.value.value" @edit="draft.edit" />
      <Versions v-else :busy="busy" :draft="parts.length > 0" @back="draft.discard" />
      <Preview v-if="tab !== 'versions' && tab !== 'redirects'" :rules="parts.length ? cleanSource(draft.value.value) : null" :blocked="!!problem || live.engine === false" />

      <SaveBar :count="parts.length" :what="parts.join(', ')" :problem="problem" :busy="busy" action="Apply" @save="apply" @discard="draft.discard" />
    </template>

    <FormDialog v-model:open="writing" title="optimizer.json" action="Use this" width="xl" :disabled="!!wrong" @submit="take">
      <p class="text-[13px] leading-relaxed text-muted-foreground">Everything on this page as the one file it is. It becomes your draft, and is applied when you say so.</p>
      <TextArea v-model="text" :rows="22" mono aria-label="optimizer.json" />
      <p v-if="wrong" class="text-xs leading-relaxed text-destructive" role="alert">{{ wrong }}</p>
    </FormDialog>
  </Remote>
</template>
