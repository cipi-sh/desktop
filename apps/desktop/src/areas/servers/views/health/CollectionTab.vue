<script setup lang="ts">
import { Power, Send } from "lucide-vue-next";
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";

import { answerOf } from "../../api";
import { count, num, size, str } from "../../lib/format";
import CopyText from "../../ui/CopyText.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Remote from "../../ui/Remote.vue";
import SaveBar from "../../ui/SaveBar.vue";
import Section from "../../ui/Section.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

interface Heartbeat {
  enabled?: boolean;
  every?: number;
  url_host?: string;
  last_ok?: boolean | null;
  last_code?: number | null;
}
interface Settings {
  enabled?: boolean;
  probe?: boolean;
  retention?: Record<string, number>;
  heartbeat?: Heartbeat;
  openmetrics?: { enabled?: boolean; port?: number; allow?: string[] };
  database?: { bytes?: number; samples?: number; rollups?: number; events?: number };
}

const settings = useServerData("metrics/settings", (api) => api.get<Settings>("/metrics/settings"));
const { run, isBusy } = useActions();
const busy = computed(() => isBusy("metrics/settings"));
const put = (body: Record<string, unknown>, label: string, done: string, after?: () => void): void =>
  void run("metrics/settings", (api) => api.put("/metrics/settings", body), { label, done, refresh: ["metrics/settings", "metrics"], after });

const FIELDS = [
  { key: "raw_days", label: "Every minute, for", unit: "days", min: 1, max: 90 },
  { key: "resolution_minutes", label: "Then an average and a peak every", unit: "minutes", min: 5, max: 60 },
  { key: "rollup_days", label: "For", unit: "days", min: 1, max: 400 },
  { key: "events_days", label: "Events, for", unit: "days", min: 7, max: 730 },
] as const;
const typed = reactive<Record<string, string>>({});
const stored = (key: string): string => str(settings.data.value?.retention?.[key]);
const reset = (): void => FIELDS.forEach((f) => (typed[f.key] = stored(f.key)));
watch(() => settings.data.value, reset, { immediate: true });
const changed = computed(() => FIELDS.filter((f) => typed[f.key] !== stored(f.key)));
function problem(key: (typeof FIELDS)[number]["key"]): string | undefined {
  const field = FIELDS.find((f) => f.key === key);
  const n = num(typed[key]);
  if (!field) return undefined;
  if (n === null || !Number.isInteger(n) || n < field.min || n > field.max) return `From ${field.min} to ${field.max}`;
  if (key === "rollup_days" && n < (num(typed.raw_days) ?? 0)) return "At least as long as every minute";
  return undefined;
}
const save = (): void => put(Object.fromEntries(FIELDS.map((f) => [f.key, Number(typed[f.key])])), "Save the retention", "Retention saved");

const beat = computed(() => settings.data.value?.heartbeat ?? {});
const beatState = computed((): { tone: Tone; word: string } => {
  if (!beat.value.enabled) return { tone: "idle", word: "Off" };
  return beat.value.last_ok === false ? { tone: "bad", word: `The last call failed, HTTP ${beat.value.last_code ?? "unknown"}` } : { tone: "ok", word: beat.value.last_ok ? "On, the last call was answered" : "On" };
});
const errors = useFormErrors(["url", "every"]);
const editing = ref(false);
const url = ref("");
const every = ref("1");
function edit(): void {
  errors.clear();
  url.value = "";
  every.value = String(beat.value.every ?? 1);
  editing.value = true;
}
const saveBeat = (): void =>
  void run("heartbeat", (api) => api.put("/metrics/heartbeat", { url: url.value.trim(), every: Number(every.value) }), {
    label: "Set the heartbeat",
    done: "Heartbeat set",
    form: errors,
    refresh: ["metrics/settings"],
    accepted: () => (editing.value = false),
  });
const dropBeat = (): void =>
  void run("heartbeat", (api) => api.delete("/metrics/heartbeat"), {
    label: "Turn off the heartbeat",
    confirm: { title: "Turn off the heartbeat?", body: "The service you gave the address of will say that the server is down, unless you pause it there too.", action: "Turn off", icon: Power },
    done: "Heartbeat off",
    refresh: ["metrics/settings"],
  });
const tested = ref<{ code?: number | null; host?: string; error?: string | null; ok?: boolean } | null>(null);
const testBeat = (): void => void run("heartbeat", (api) => api.post("/metrics/heartbeat/test"), { label: "Test the heartbeat", accepted: (reply) => (tested.value = answerOf<NonNullable<typeof tested.value>>(reply)) });
</script>

<template>
  <Remote v-slot="{ data }" :from="settings" what="Collection" height="320px">
    <Section title="Collection" description="The server measures itself and its apps every minute, and keeps the numbers in a file of its own. Alerts do not depend on it.">
      <Details>
        <DetailRow label="Measure every minute">
          <span class="flex items-center gap-3"><Switch :model-value="data.enabled !== false" :disabled="busy" aria-label="Measure every minute" @update:model-value="put({ enabled: $event }, $event ? 'Turn on collection' : 'Turn off collection', $event ? 'Collection is on' : 'Collection is off')" /><span class="text-muted-foreground">{{ data.enabled !== false ? "On" : "Off, what was measured is kept" }}</span></span>
        </DetailRow>
        <DetailRow label="Ask the apps">
          <span class="flex items-center gap-3"><Switch :model-value="data.probe !== false" :disabled="busy" aria-label="Ask the apps" @update:model-value="put({ probe: $event }, $event ? 'Ask the apps every minute' : 'Stop asking the apps', $event ? 'The apps are asked every minute' : 'The apps are no longer asked')" /><span class="text-muted-foreground">The URL of each health check, for response time and uptime</span></span>
        </DetailRow>
        <DetailRow label="Kept now"><span class="text-muted-foreground"><span class="font-mono text-[12.5px] text-foreground">{{ size(data.database?.bytes ?? 0) }}</span>: {{ count(data.database?.samples ?? 0, "minute") }}, {{ count(data.database?.rollups ?? 0, "average") }}, {{ count(data.database?.events ?? 0, "event") }}</span></DetailRow>
        <DetailRow label="OpenMetrics">
          <span v-if="data.openmetrics?.enabled">Port <span class="font-mono text-[12.5px]">{{ data.openmetrics.port ?? 9273 }}</span>, from {{ (data.openmetrics.allow ?? []).join(", ") || "nowhere" }}</span>
          <span v-else class="flex flex-wrap items-center gap-x-1.5 text-muted-foreground">Off. For a Prometheus of yours, on the server: <CopyText value="sudo cipi metrics openmetrics on --allow=<IP>" label="command" /></span>
        </DetailRow>
      </Details>
    </Section>
    <Section title="How long it is kept" description="A shorter time deletes what is older within the hour.">
      <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Field v-for="field in FIELDS" :key="field.key" v-slot="{ id, invalid }" :label="field.label" :error="problem(field.key)">
          <span class="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Select v-if="field.key === 'resolution_minutes'" :id="id" v-model="typed[field.key] as string" class="h-9 w-24" :options="['5', '10', '15', '30', '60'].map((m) => ({ value: m, label: m }))" />
            <Input v-else :id="id" v-model="typed[field.key]" type="number" class="w-24" :min="field.min" :max="field.max" :aria-invalid="invalid" />
            {{ field.unit }}
          </span>
        </Field>
      </div>
    </Section>
    <Section title="Heartbeat" description="The server calls an address every few minutes. When the calls stop, the service behind it tells you: the one outage a server cannot report itself. Healthchecks.io, Uptime Kuma and Better Stack give such an address.">
      <template #actions>
        <Button v-if="data.heartbeat?.enabled" variant="outline" size="sm" :disabled="isBusy('heartbeat')" @click="testBeat"><Send /> Call it now</Button>
        <Button variant="outline" size="sm" :disabled="isBusy('heartbeat')" @click="edit">{{ data.heartbeat?.enabled ? "Change" : "Set up" }}</Button>
        <Button v-if="data.heartbeat?.enabled" variant="ghost" size="sm" :disabled="isBusy('heartbeat')" @click="dropBeat">Turn off</Button>
      </template>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px]">
        <Status :tone="beatState.tone">{{ beatState.word }}</Status>
        <span v-if="data.heartbeat?.enabled" class="text-muted-foreground">Every {{ count(data.heartbeat.every ?? 1, "minute") }}, <span class="font-mono text-[12.5px]">{{ data.heartbeat.url_host }}</span></span>
        <span v-if="tested" class="text-muted-foreground">Called now: {{ tested.error || `HTTP ${tested.code ?? "unknown"}` }}</span>
      </div>
    </Section>
    <SaveBar :count="changed.length" :busy="busy" :blocked="changed.some((f) => problem(f.key))" @save="save" @discard="reset" />
  </Remote>
  <FormDialog v-model:open="editing" title="Heartbeat" action="Save" :busy="isBusy('heartbeat')" :errors="errors" :disabled="!/^https?:\/\/\S+$/.test(url.trim())" @submit="saveBeat">
    <Field v-slot="{ id, invalid }" label="Address to call" :error="errors.fields.value.url" hint="It is a secret: who knows it can say that the server is alive. The server does not send it back.">
      <Input :id="id" v-model="url" type="url" placeholder="https://hc-ping.com/…" autocomplete="off" :aria-invalid="invalid" />
    </Field>
    <Field v-slot="{ id }" label="Every"><Select :id="id" v-model="every" class="h-9 w-40" :options="[1, 2, 5, 10, 15, 30, 60].map((m) => ({ value: String(m), label: count(m, 'minute') }))" /></Field>
  </FormDialog>
</template>
