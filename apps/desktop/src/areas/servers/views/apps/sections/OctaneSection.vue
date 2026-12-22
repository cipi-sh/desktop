<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { str } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";
import SectionLink from "../SectionLink.vue";
import { useApp } from "../useApp";
import { useRuntimes } from "../useRuntimes";

/** An Octane app runs two PHP: the one inside FrankenPHP answers, the server's
 *  does everything else. This keeps them on one version. */
interface Octane {
  php?: string;
  octane_php?: string | null;
  build?: string | null;
  frankenphp?: string | null;
  state?: string;
  restart_pending?: boolean;
  available_php?: string[];
  fix?: { command?: string; why?: string } | null;
}
const { app, name, key, path, data } = useApp();
const { run, isBusy } = useActions();
const { php, load } = useRuntimes();
const octane = useServerData<Octane>(data("octane"), (api) => api.get(path("octane")));
void load();

const STATES: Record<string, { tone: Tone; word: string }> = {
  ok: { tone: "ok", word: "One PHP" },
  mismatch: { tone: "warn", word: "Two PHP versions" },
  vulnerable: { tone: "bad", word: "Security fixes are waiting" },
  unpinned: { tone: "idle", word: "Not pinned yet" },
  missing: { tone: "bad", word: "Its build is gone" },
};
const own = computed(() => str(octane.data.value?.php) || str(app.value.php));
const minor = computed(() => str(octane.data.value?.octane_php).split(".").slice(0, 2).join(".") || own.value);
const chosen = ref("");
watch(own, (now) => (chosen.value ||= now), { immediate: true });
const options = computed(() => {
  const all = php.value.current.length ? php.value.current : [own.value].filter(Boolean);
  const here = octane.data.value?.available_php ?? [];
  return all.map((version) => ({ value: version, label: `PHP ${version}${version === own.value && version === minor.value ? ", as now" : here.includes(version) ? "" : ", to download"}` }));
});
/** The version the server says would put both on one. */
const fix = computed(() => /(\d+\.\d+)\s*$/.exec(str(octane.data.value?.fix?.command))?.[1] ?? null);
const refresh = [key, data("octane"), "apps"];
const working = computed(() => isBusy("octane"));

async function put(version: string): Promise<void> {
  if (await confirm({ title: `Put ${name} on PHP ${version}?`, body: "Octane restarts on it and has to answer. If it does not, the build it had comes back.", action: "Switch PHP", calm: true }))
    await run("octane", (api) => api.put(path("octane", "php"), { php: version }), { label: `PHP ${version} for ${name}`, done: `${name} runs on PHP ${version}`, refresh });
}
async function restart(): Promise<void> {
  if (await confirm({ title: `Restart Octane of ${name}?`, body: "Requests wait a moment while it comes back.", action: "Restart", calm: true }))
    await run("octane", (api) => api.post(path("octane", "restart")), { label: `Restart Octane of ${name}`, done: "Octane restarted", refresh });
}
async function upgrade(): Promise<void> {
  if (await confirm({ title: `Update FrankenPHP of ${name}?`, body: `It moves to the newest build on PHP ${minor.value}. Octane restarts and has to answer.`, action: "Update it", calm: true }))
    await run("octane", (api) => api.post("/frankenphp/upgrade", { app: name }), { label: `Update FrankenPHP of ${name}`, done: "FrankenPHP is up to date", refresh });
}
</script>

<template>
  <Section title="Octane" description="The app stays in memory, and FrankenPHP answers its requests with the PHP built into it.">
    <template #actions>
      <Status v-if="octane.data.value" class="mr-2" :busy="working" :tone="STATES[octane.data.value.state ?? '']?.tone ?? 'idle'">{{ STATES[octane.data.value.state ?? '']?.word ?? "Unknown" }}</Status>
      <Button variant="outline" size="sm" :disabled="working || !octane.data.value" @click="restart"><Spinner v-if="working" class="size-3.5" />Restart</Button>
    </template>
    <Remote v-slot="{ data: found }" :from="octane" what="Octane" height="10rem" bare>
      <div class="space-y-4">
        <div v-if="found.state === 'mismatch'" class="flex items-start gap-4 border border-warning/40 bg-warning/10 px-4 py-3 text-[13px]">
          <p class="min-w-0 flex-1 leading-relaxed">Requests run on PHP {{ found.octane_php }}, while Composer, artisan and the workers run on PHP {{ found.php }}. A package installed for one may not load on the other.</p>
          <Button v-if="fix" variant="outline" size="sm" class="shrink-0" :disabled="working" @click="put(fix)">Put all on PHP {{ fix }}</Button>
          <CopyText v-else-if="found.fix?.command" :value="`sudo ${found.fix.command}`" label="the command" />
        </div>
        <InfoBanner v-if="found.state === 'vulnerable'" variant="destructive">The PHP inside FrankenPHP is not updated with the server. Update FrankenPHP to get its security fixes.</InfoBanner>
        <InfoBanner v-if="found.state === 'missing'" variant="destructive">The build of this app is not on the server any more. Choose a PHP version below to get one.</InfoBanner>
        <InfoBanner v-if="found.state === 'unpinned'">The app runs the FrankenPHP it downloaded at its first deploy. Switch PHP or update it once, and Cipi looks after it from then on.</InfoBanner>
        <InfoBanner v-if="found.restart_pending" variant="warning">Its build changed, and Octane still runs the one before. Restart it.</InfoBanner>
        <Details>
          <DetailRow label="Requests" :value="found.octane_php ? `PHP ${found.octane_php}` : null" />
          <DetailRow label="Everything else" hint="Composer, artisan, workers" :value="`PHP ${own}`" />
          <DetailRow label="FrankenPHP">
            <span>{{ found.frankenphp ?? "Unknown" }}</span> <span v-if="found.build" class="font-mono text-xs text-muted-foreground">{{ found.build }}</span>
            <template #action><Button variant="outline" size="sm" :disabled="working" @click="upgrade">Update</Button></template>
          </DetailRow>
          <DetailRow v-if="app.octane_port" label="Port" :value="app.octane_port" mono />
          <DetailRow label="Log"><CopyText :value="`/var/log/cipi-apps/${name}/octane.log`" label="the path" /> <SectionLink section="logs" class="ml-2 text-xs">Read it</SectionLink></DetailRow>
        </Details>
        <form class="border-t pt-4" @submit.prevent="put(chosen)">
          <Field v-slot="{ id }" label="Switch PHP" hint="For both at once. The list has the versions installed on the server.">
            <div class="flex gap-2">
              <Select :id="id" v-model="chosen" class="h-9 w-64" :options="options" />
              <Button type="submit" variant="outline" class="h-9" :disabled="working || (chosen === own && chosen === minor)">Switch</Button>
            </div>
          </Field>
        </form>
      </div>
    </Remote>
  </Section>
</template>
