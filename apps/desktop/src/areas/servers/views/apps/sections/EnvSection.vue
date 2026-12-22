<script setup lang="ts">
import { ClipboardPaste } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { count as counted, size } from "../../../lib/format";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions } from "../../../useServer";
import { appType, hasOwnServer, isOctane, isProduction } from "../app";
import PasteDialog from "../env/PasteDialog.vue";
import ReviewDialog from "../env/ReviewDialog.vue";
import { bytesOf, dropDuplicates, duplicates, MAX_BYTES, quoteLoose } from "../env/text";
import { useEnv } from "../env/useEnv";
import VariableList from "../env/VariableList.vue";
import { useApp } from "../useApp";
import { useAppActions } from "../useAppActions";
import { useDeploy } from "../deploy/data";

/** The `.env` of the app: as a list, or as the text it is. Both edit the same
 *  draft, and nothing is saved before its changes were seen. */
const { app, name, path } = useApp();
const { run, isBusy } = useActions();
const { deploy, restart } = useAppActions();
const { active } = useDeploy(name);
const { file, text, base, parsed, changes, count, discard, save, problem, saving } = useEnv();

const view = ref<"list" | "text">("list");
const pasting = ref(false);
const reviewing = ref(false);
const moved = ref(false);
const saved = ref(false);
const twice = computed(() => duplicates(parsed.value.entries));
const loose = computed(() => parsed.value.entries.filter((entry) => entry.loose).map(({ key }) => key));
const bytes = computed(() => bytesOf(text.value));
const type = computed(() => appType(app.value));
/** When the app takes the new values, and what makes it do so now. */
const takes = computed(() => {
  if (type.value === "wordpress") return { when: "WordPress reads it at every request.", how: null };
  if (type.value === "laravel") return isOctane(app.value) ? { when: "The app reads it at its next deploy.", how: "deploy" } : { when: "The app reads it at its next deploy, or when its config is cached again.", how: "config" };
  if (type.value === "symfony") return { when: "The app reads it at its next deploy.", how: "deploy" };
  return hasOwnServer(app.value) ? { when: "The app reads it when it is built and when it starts.", how: "restart" } : { when: "The app reads it when it is built, so at its next deploy.", how: "deploy" };
});
const warning = computed(() => (parsed.value.problems[0] ? `Line ${parsed.value.problems[0].line} ${parsed.value.problems[0].text} The app may not read the file.` : null));

function review(): void {
  moved.value = false;
  problem.value = null;
  reviewing.value = true;
}
async function confirmSave(): Promise<void> {
  const end = await save();
  moved.value = end === "moved";
  if (end !== "saved") return;
  reviewing.value = false;
  saved.value = takes.value.how !== null;
}
async function apply(): Promise<void> {
  if (takes.value.how === "restart") await restart(app.value);
  else if (takes.value.how === "config") await run("env/apply", (api) => api.post(path("artisan"), { command: "config:cache" }), { label: "Cache the config again", done: "The app has the new values" });
  else await deploy(name);
  saved.value = false;
}
</script>

<template>
  <Section flush :description="takes.when">
    <template #actions>
      <Button variant="outline" size="sm" :disabled="!file.data.value" @click="pasting = true"><ClipboardPaste /> Paste variables</Button>
      <SegmentedControl :model-value="view" :options="[{ value: 'list', label: 'List' }, { value: 'text', label: 'Text' }]" variant="plain" size="sm" aria-label="How to show the file" @update:model-value="view = $event as 'list' | 'text'" />
    </template>
    <Remote v-slot="{ data: found }" :from="file" what="The .env" height="20rem" bare>
      <div v-if="twice.length || loose.length || parsed.problems.length" class="space-y-2 border-b px-5 py-3 text-[13px]">
        <InfoBanner v-if="twice.length" variant="warning"><span class="flex items-center gap-3"><span class="min-w-0 flex-1">{{ twice.join(", ") }} {{ twice.length === 1 ? "is" : "are" }} in the file more than once. The last one counts.</span><Button variant="outline" size="sm" class="shrink-0" @click="text = dropDuplicates(text)">Keep the last</Button></span></InfoBanner>
        <InfoBanner v-if="loose.length" variant="warning"><span class="flex items-center gap-3"><span class="min-w-0 flex-1">{{ loose.join(", ") }} {{ loose.length === 1 ? "has" : "have" }} spaces without quotes around them. Laravel refuses the whole file for that.</span><Button variant="outline" size="sm" class="shrink-0" @click="text = quoteLoose(text)">Add the quotes</Button></span></InfoBanner>
        <InfoBanner v-for="found in parsed.problems.slice(0, 4)" :key="found.line" variant="warning">Line {{ found.line }} {{ found.text }} <button v-if="view === 'list'" type="button" class="font-medium underline underline-offset-2" @click="view = 'text'">Change it as text</button></InfoBanner>
      </div>
      <VariableList v-if="view === 'list'" v-model="text" :base="base" :entries="parsed.entries" />
      <div v-else class="p-5">
        <TextArea v-model="text" mono wrap="off" class="whitespace-pre" :rows="Math.min(32, Math.max(12, parsed.lines.length + 1))" aria-label="The .env as text" autocapitalize="none" />
        <p class="mt-2 flex justify-between text-xs text-muted-foreground"><span>{{ found.raw ? "The file as it is, comments included. Every value shows." : "This server lists the variables only. The comments of the file stay as they are." }}</span><span :class="bytes > MAX_BYTES ? 'text-destructive' : ''">{{ size(bytes) }} of 64 KB</span></p>
      </div>
    </Remote>
  </Section>

  <div v-if="saved && count === 0" class="flex items-center gap-4 border bg-card px-5 py-3 text-[13px]" role="status">
    <p class="min-w-0 flex-1">Saved. The app still runs with the old values.</p>
    <Button variant="ghost" size="sm" @click="saved = false">Later</Button>
    <Button variant="outline" size="sm" :disabled="active || isBusy(`deploy/${name}`) || isBusy('env/apply')" @click="apply">{{ takes.how === "restart" ? "Restart the app" : takes.how === "config" ? "Cache the config now" : "Deploy now" }}</Button>
  </div>
  <div v-if="count > 0" class="sticky bottom-4 z-10 flex items-center gap-3 border border-foreground/30 bg-card px-5 py-3 text-[13px]" role="status">
    <p class="min-w-0 flex-1"><span class="font-medium">{{ counted(count, "change") }}</span> <span class="text-muted-foreground">not saved yet</span></p>
    <Button variant="ghost" size="sm" @click="discard">Discard</Button>
    <Button variant="outline" size="sm" :disabled="saving || bytes > MAX_BYTES || text.trim() === ''" :title="text.trim() === '' ? 'The server does not take an empty file' : undefined" @click="review">Review and save</Button>
  </div>

  <PasteDialog v-model="text" v-model:open="pasting" />
  <ReviewDialog v-model:open="reviewing" :changes="changes" :busy="saving" :moved="moved" :problem="problem" :production="isProduction(app)" :app="name" :warning="warning" @save="confirmSave" />
</template>
