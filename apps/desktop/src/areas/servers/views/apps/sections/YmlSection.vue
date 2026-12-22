<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";

import { count } from "../../../lib/format";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";
import { envOf, isNode } from "../app";
import { useApp } from "../useApp";

/** What the repository wants of the server, in its cipi.yml, next to what the
 *  server has. */
interface Yml {
  env?: string;
  file?: string | null;
  auto?: boolean;
  valid?: boolean | null;
  in_sync?: boolean | null;
  errors?: string[];
  warnings?: string[];
  blockers?: string[];
  notes?: string[];
  changes?: { kind?: string; summary?: string }[];
  sudoers?: boolean;
}
const { app, name, key, path, data } = useApp();
const { run, isBusy } = useActions();
const yml = useServerData<Yml>(data("yml"), (api) => api.get(path("yml")));
const env = computed(() => yml.data.value?.env || envOf(app.value));
const changes = computed(() => yml.data.value?.changes ?? []);
const blocked = computed(() => (yml.data.value?.blockers ?? []).length > 0);
const ready = computed(() => !!yml.data.value?.file && yml.data.value.valid !== false && !blocked.value && yml.data.value.in_sync !== true && changes.value.length > 0);
const state = computed<{ tone: Tone; word: string }>(() => {
  const now = yml.data.value;
  if (!now?.file) return { tone: "idle", word: "No file" };
  if (now.valid === false) return { tone: "bad", word: "Not valid" };
  if (blocked.value) return { tone: "bad", word: "Blocked" };
  return now.in_sync ? { tone: "ok", word: "The server has all of it" } : { tone: "warn", word: `${count(changes.value.length, "change")} to apply` };
});
const KINDS: Record<string, string> = { php: "PHP", "alias-add": "Domain", "alias-remove": "Domain", basicauth: "Password", routes: "Routing", search: "Search", ini: "PHP setting", limits: "Limit", "worker-add": "Worker", "worker-remove": "Worker" };
const REACH = "the domains, PHP settings, limits, workers, deploy steps, scheduled commands, databases and backups of this app";

const apply = (): Promise<boolean> =>
  run("yml", (api) => api.post(path("yml", "apply")), {
    label: `Apply cipi.yml of ${name}`,
    confirm: { title: `Apply ${count(changes.value.length, "change")} to ${name}?`, body: "The server takes over what cipi.yml says. The list below is what changes.", action: "Apply them", calm: true },
    done: "The server has what cipi.yml says",
    refresh: [data("yml"), key, "apps"],
  });
const setAuto = (on: boolean): Promise<boolean> =>
  run("yml/auto", (api) => api.post(path("yml", "auto", on ? "enable" : "disable")), {
    label: "Apply cipi.yml at every deploy",
    confirm: on
      ? { title: "Apply cipi.yml after every deploy?", body: `Whoever can push to the repository can then change ${REACH}${isNode(app.value) ? ", and how it is built and started" : ""}.`, action: "Turn on", calm: true }
      : { title: "Stop applying cipi.yml by itself?", body: "Deploys leave the settings of the server alone. You apply the file from here.", action: "Turn off", calm: true },
    done: on ? "cipi.yml counts at every deploy" : "cipi.yml waits for you",
    after: (reply) => yml.mutate((now) => ({ ...now, auto: on, sudoers: (reply.data as Yml | undefined)?.sudoers })),
  });
</script>

<template>
  <Section title="cipi.yml" description="The settings of the server that the repository asks for, compared with what the server has now.">
    <template #actions>
      <Status v-if="yml.data.value" class="mr-2" :tone="state.tone">{{ state.word }}</Status>
      <Button v-if="yml.data.value?.file" variant="outline" size="sm" :disabled="!ready || isBusy('yml')" @click="apply"><Spinner v-if="isBusy('yml')" class="size-3.5" />Apply</Button>
    </template>
    <Remote v-slot="{ data: found }" :from="yml" what="cipi.yml" height="12rem" bare>
      <div v-if="!found.file" class="space-y-3 text-[13px] leading-relaxed">
        <p>The live release has no cipi.yml. Add one at the root of the repository and deploy, and the settings of this app are kept with its code.</p>
        <p class="text-muted-foreground">To start from what the server has now, run this there and commit what it prints:</p>
        <CopyText :value="`sudo cipi yml generate ${name}`" label="the command" block />
        <p class="text-xs text-muted-foreground">For the environment <code class="font-mono">{{ env }}</code> alone, call it <code class="font-mono">cipi-{{ env }}.yml</code>. It is read before cipi.yml.</p>
      </div>
      <div v-else class="space-y-4">
        <InfoBanner v-if="found.valid === false" variant="destructive"><p class="font-medium">The file is not valid. Fix it in the repository, then deploy.</p><p v-for="line in found.errors" :key="line" class="font-mono">{{ line }}</p></InfoBanner>
        <InfoBanner v-if="blocked" variant="destructive"><p class="font-medium">Nothing can be applied before this is solved.</p><p v-for="line in found.blockers" :key="line">{{ line }}</p></InfoBanner>
        <InfoBanner v-if="found.warnings?.length" variant="warning"><p v-for="line in found.warnings" :key="line">{{ line }}</p></InfoBanner>
        <ul v-if="changes.length && found.valid !== false" class="border bg-background">
          <li v-for="(change, i) in changes" :key="i" class="flex items-center gap-4 border-b px-4 py-2 text-[13px] last:border-b-0"><span class="w-24 shrink-0 text-xs text-muted-foreground">{{ KINDS[change.kind ?? ""] ?? change.kind }}</span><span class="selectable min-w-0 flex-1 break-words font-mono text-[12.5px]">{{ change.summary }}</span></li>
        </ul>
        <Details>
          <DetailRow label="File" :value="found.file" copy />
          <DetailRow label="Environment"><code class="font-mono text-[12.5px]">{{ env }}</code> <span class="text-xs text-muted-foreground">reads cipi-{{ env }}.yml, then cipi.yml</span></DetailRow>
        </Details>
        <div v-if="found.notes?.length" class="text-xs leading-relaxed text-muted-foreground"><p v-for="line in found.notes" :key="line">{{ line }}</p></div>
      </div>
    </Remote>
  </Section>

  <Section v-if="yml.data.value" title="At every deploy">
    <div class="flex items-start gap-4 text-[13px]">
      <Switch class="mt-0.5" :model-value="yml.data.value.auto === true" :disabled="isBusy('yml/auto')" aria-label="Apply cipi.yml after every deploy" @update:model-value="setAuto" />
      <div class="min-w-0 flex-1">
        <p class="font-medium">{{ yml.data.value.auto ? "cipi.yml is applied after every deploy" : "cipi.yml is applied only from here" }}</p>
        <p class="mt-0.5 leading-relaxed text-muted-foreground">While this is on, whoever can push to the repository can change {{ REACH }}.</p>
        <p v-if="yml.data.value.auto && yml.data.value.sudoers === false" class="mt-2 text-warning">A deploy by push cannot apply it yet. On the server, run <CopyText :value="`sudo cipi yml auto ${name} on`" label="the command" /></p>
      </div>
    </div>
  </Section>
</template>
