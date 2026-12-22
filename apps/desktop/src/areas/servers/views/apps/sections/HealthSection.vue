<script setup lang="ts">
import { CircleX, Info, TriangleAlert } from "lucide-vue-next";
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { ago, count, fullDate, num, size, str } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { engineLabel, isLaravel, siteUrl } from "../app";
import SectionLink from "../SectionLink.vue";
import { useApp } from "../useApp";

/** How the app does: what it answers from outside, and what is wrong inside. */
const { app, name, path, data } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors(["url", "expect"]);

interface Check {
  enabled?: boolean;
  url?: string | null;
  expect?: number | null;
  state?: string | null;
  failcount?: number;
}
interface AppHealth {
  checked_at?: string;
  scheduler?: { enabled?: boolean; state?: string; last_run?: string | null; last_exit?: number | null };
  processes?: { name?: string; role?: string; state?: string }[];
  databases?: { name?: string; engine?: string; bytes?: number | null; tables?: number | null }[];
  valkey?: { target?: string; port?: number; used_memory?: number; maxmemory?: number; keys?: number | null; reachable?: boolean } | null;
  checks?: { level?: string; check?: string; message?: string }[];
}

const http = useServerData<Check>(data("health"), (api) => api.get(path("health")));
const inside = useServerData<AppHealth>(data("status"), (api) => api.get(path("status"), { timeout: 60 }));

const standard = computed(() => `${siteUrl(app.value).replace(/^http:/, "https:")}${isLaravel(app.value) ? "/up" : "/"}`);
const form = reactive({ url: "", expect: "200" });
watch(
  http.data,
  (check) => {
    if (check) Object.assign(form, { url: str(check.url) || standard.value, expect: str(check.expect) || "200" });
  },
  { immediate: true },
);
const changed = computed(() => form.url.trim() !== str(http.data.value?.url) || Number(form.expect) !== Number(http.data.value?.expect ?? 200));
const wrong = computed(() => ({
  url: form.url.trim() === "" || /^https?:\/\/.+/i.test(form.url.trim()) ? null : "An address that starts with https://.",
  expect: /^[1-5]\d\d$/.test(form.expect.trim()) ? null : "A status between 100 and 599.",
}));
const result = ref<{ ok?: boolean; got?: string; expect?: number } | null>(null);

const state = computed<{ tone: Tone; word: string }>(() => {
  const check = http.data.value;
  if (!check?.enabled) return { tone: "idle", word: "Off" };
  if (check.state === "ok") return { tone: "ok", word: "Answers" };
  if (check.state === "fail") return { tone: "bad", word: `Failed ${count(check.failcount ?? 1, "time")} in a row` };
  return { tone: "idle", word: "Waiting for its first check" };
});

async function save(): Promise<void> {
  if (wrong.value.url || wrong.value.expect) return;
  await run("health", (api) => api.put(path("health"), { url: form.url.trim() || null, expect: Number(form.expect) }), {
    label: "Save the health check",
    done: "Health check saved",
    form: errors,
    after: (reply) => {
      result.value = null;
      http.mutate((reply.data ?? {}) as Check);
    },
  });
}
async function off(): Promise<void> {
  if (!(await confirm({ title: `Turn the health check of ${name} off?`, body: "Nobody is told any more when the site stops answering.", action: "Turn off" }))) return;
  await run("health", (api) => api.delete(path("health")), { label: "Turn the health check off", done: "Health check is off", refresh: [data("health")] });
}
const checkNow = (): Promise<boolean> =>
  run("health/check", (api) => api.post(path("health", "check"), null, { timeout: 60 }), {
    label: "Check the site",
    refresh: [data("health")],
    after: (reply) => (result.value = (reply.data ?? null) as typeof result.value),
  });

const RANK: Record<string, number> = { crit: 0, warn: 1, info: 2 };
const checks = computed(() => [...(inside.data.value?.checks ?? [])].sort((a, b) => (RANK[a.level ?? ""] ?? 3) - (RANK[b.level ?? ""] ?? 3)));
const SCHEDULER: Record<string, { tone: Tone; word: string; why?: string }> = {
  ok: { tone: "ok", word: "Runs" },
  late: { tone: "warn", word: "Late", why: "It should run every minute. Either cron does not call it, or a run never ends." },
  failing: { tone: "bad", word: "Failing", why: "Its last run ended with an error. The log of the app says which task." },
  waiting: { tone: "idle", word: "Waiting for its first run" },
  off: { tone: "idle", word: "Off" },
  "n/a": { tone: "idle", word: "This app has none" },
};
const scheduler = computed(() => ({ ...(SCHEDULER[str(inside.data.value?.scheduler?.state)] ?? { tone: "idle" as Tone, word: "Unknown" }), ...inside.data.value?.scheduler }));
const processTone = (word: string | undefined): Tone => (word === "RUNNING" ? "ok" : ["STARTING", "STOPPED"].includes(word ?? "") ? "warn" : "bad");
const said = (word: string | undefined): string => str(word).charAt(0) + str(word).slice(1).toLowerCase();
</script>

<template>
  <Section title="Health check" description="Cipi asks this address every five minutes and after every deploy. After three failures in a row it sends an alert.">
    <template #actions><Status v-if="http.data.value" :tone="state.tone">{{ state.word }}</Status></template>
    <Remote v-slot="{ data: check }" :from="http" what="The health check" height="6rem" bare>
      <form class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_130px]" @submit.prevent="save">
        <Field v-slot="{ id }" label="Address" :error="(form.url && wrong.url) || errors.fields.value.url" :hint="isLaravel(app) ? 'Laravel answers on /up when its health route is on in bootstrap/app.php.' : undefined">
          <Input :id="id" v-model="form.url" class="font-mono text-[13px]" :placeholder="standard" maxlength="512" />
        </Field>
        <Field v-slot="{ id }" label="Expected status" :error="wrong.expect || errors.fields.value.expect">
          <Input :id="id" v-model="form.expect" class="font-mono text-[13px]" inputmode="numeric" maxlength="3" />
        </Field>
        <p v-if="errors.message.value" class="text-xs text-destructive lg:col-span-2" role="alert">{{ errors.message.value }}</p>
        <div class="flex items-center gap-2 lg:col-span-2">
          <Button type="submit" variant="outline" size="sm" :disabled="isBusy('health') || !!wrong.url || !!wrong.expect || (check.enabled && !changed)">{{ check.enabled ? "Save" : "Turn on" }}</Button>
          <template v-if="check.enabled">
            <Button variant="outline" size="sm" :disabled="isBusy('health/check')" @click="checkNow"><Spinner v-if="isBusy('health/check')" class="size-3.5" />Check now</Button>
            <Button variant="ghost" size="sm" :disabled="isBusy('health')" @click="off">Turn off</Button>
          </template>
          <Status v-if="result" class="ml-2" :tone="result.ok ? 'ok' : 'bad'">{{ result.got === "000" ? "No answer" : `It answered ${result.got}` }}<template v-if="!result.ok">, not {{ result.expect }}</template></Status>
        </div>
      </form>
    </Remote>
  </Section>

  <Section title="Inside the app" description="What the address does not show: the setup and its .env, the scheduler, the processes and the data." flush>
    <template #actions>
      <span v-if="inside.data.value?.checked_at" class="text-xs text-muted-foreground" :title="fullDate(inside.data.value.checked_at)">Looked {{ ago(inside.data.value.checked_at) }}</span>
      <Button variant="outline" size="sm" :disabled="inside.refreshing.value || inside.loading.value" @click="inside.refresh()"><Spinner v-if="inside.refreshing.value" class="size-3.5" />Look again</Button>
    </template>
    <Remote v-slot="{ data: found }" :from="inside" what="The state of the app" height="14rem" bare>
      <p v-if="checks.length === 0" class="px-5 py-4 text-[13px]"><Status tone="ok">Nothing wrong in the setup or the .env of this app.</Status></p>
      <ul v-else>
        <li v-for="(check, i) in checks" :key="i" class="flex items-start gap-3 border-b px-5 py-3 text-[13px] leading-relaxed last:border-b-0">
          <CircleX v-if="check.level === 'crit'" class="mt-0.5 size-4 shrink-0 text-destructive" aria-label="To fix" />
          <TriangleAlert v-else-if="check.level === 'warn'" class="mt-0.5 size-4 shrink-0 text-warning" aria-label="To look at" />
          <Info v-else class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Good to know" />
          <span class="selectable min-w-0">{{ check.message }}</span>
        </li>
      </ul>
      <div class="grid border-t lg:grid-cols-2">
        <div class="border-b p-5 lg:border-r">
          <p class="eyebrow mb-2">Scheduler</p>
          <Details>
            <DetailRow label="State"><Status :tone="scheduler.tone">{{ scheduler.word }}</Status></DetailRow>
            <DetailRow v-if="scheduler.enabled && scheduler.last_run" label="Last run"><span :title="fullDate(scheduler.last_run)">{{ ago(scheduler.last_run) }}</span></DetailRow>
            <DetailRow v-if="scheduler.enabled && num(scheduler.last_exit)" label="Ended with" :value="`Exit code ${scheduler.last_exit}`" />
          </Details>
          <p v-if="scheduler.why" class="mt-2 text-xs leading-relaxed text-muted-foreground">{{ scheduler.why }} <SectionLink section="logs">See the logs</SectionLink></p>
        </div>
        <div class="border-b p-5">
          <p class="eyebrow mb-2">Processes</p>
          <p v-if="!found.processes?.length" class="text-[13px] text-muted-foreground">None beside the site: no queue worker, no Horizon, no server of its own.</p>
          <Details v-else>
            <div v-for="(process, i) in found.processes" :key="i" class="flex min-h-9 items-center gap-4 border-b py-1.5 last:border-b-0">
              <span class="min-w-0 flex-1 truncate font-mono text-[12.5px]" :title="process.name">{{ process.name }}</span>
              <span class="shrink-0 text-xs text-muted-foreground">{{ process.role }}</span>
              <Status class="w-24 shrink-0" :tone="processTone(process.state)">{{ said(process.state) }}</Status>
            </div>
          </Details>
        </div>
        <div class="p-5 max-lg:border-b lg:border-r">
          <p class="eyebrow mb-2">Databases</p>
          <p v-if="!found.databases?.length" class="text-[13px] text-muted-foreground">No database belongs to this app.</p>
          <div v-for="(db, i) in found.databases" :key="i" class="flex min-h-9 items-center gap-4 border-b py-1.5 text-[13px] last:border-b-0">
            <span class="min-w-0 flex-1 truncate font-mono text-[12.5px]">{{ db.name }}</span>
            <span class="text-xs text-muted-foreground">{{ engineLabel(db.engine) }}<template v-if="typeof db.tables === 'number'">, {{ count(db.tables, "table") }}</template></span>
            <span class="w-20 text-right tabular-nums">{{ size(db.bytes) }}</span>
          </div>
        </div>
        <div class="p-5">
          <p class="eyebrow mb-2">Valkey</p>
          <p v-if="!found.valkey" class="text-[13px] text-muted-foreground">This app does not use it.</p>
          <p v-else-if="found.valkey.reachable === false" class="text-[13px]"><Status tone="bad">Port {{ found.valkey.port }} does not answer</Status></p>
          <Details v-else>
            <DetailRow label="Which" :value="`${found.valkey.target === 'own' ? 'Its own' : 'Shared with other apps'}, port ${found.valkey.port}`" />
            <DetailRow label="Memory" :value="`${size(found.valkey.used_memory)}${found.valkey.maxmemory ? ` of ${size(found.valkey.maxmemory)}` : ''}`" />
            <DetailRow v-if="typeof found.valkey.keys === 'number'" label="Keys" :value="found.valkey.keys.toLocaleString('en')" />
          </Details>
        </div>
      </div>
    </Remote>
  </Section>
</template>
