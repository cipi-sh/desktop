<script setup lang="ts">
import { Eraser, Power } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { count, num, size } from "../../lib/format";
import AppLink from "../../ui/AppLink.vue";
import Check from "../../ui/Check.vue";
import CopyText from "../../ui/CopyText.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status from "../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

interface SlowLog {
  enabled: boolean;
  seconds: number | null;
  not_using_indexes?: boolean;
  size_bytes?: number;
}
interface Query {
  fingerprint?: string;
  query: string;
  database?: string | null;
  app?: string | null;
  count: number;
  avg_seconds: number;
  max_seconds: number;
  hint?: string | null;
}
interface Digest {
  queries: number;
  seconds: number;
  shapes: number;
  top?: Query[];
}

/** The queries of MariaDB or MySQL over a limit, grouped by their shape. */
const log = useServerData("dbs/slowlog", (api) => api.get<SlowLog>("/dbs/slowlog"));
const range = ref("24h");
const digest = useServerData("dbs/slowlog/digest", (api) => api.get<Digest>("/dbs/slowlog/digest", { query: { range: range.value, top: 10 } }), { immediate: false });
watch([() => log.data.value?.enabled, range], ([on]) => on && void digest.refresh({ force: true }), { immediate: true });
const { run, isBusy } = useActions();
const errors = useFormErrors(["seconds"]);
const busy = computed(() => isBusy("slowlog"));

const editing = ref(false);
const seconds = ref("1");
const noIndex = ref(false);
function edit(): void {
  errors.clear();
  seconds.value = String(log.data.value?.seconds ?? 1);
  noIndex.value = log.data.value?.not_using_indexes === true;
  editing.value = true;
}
const save = (): void =>
  void run("slowlog", (api) => api.put("/dbs/slowlog", { seconds: seconds.value, no_index: noIndex.value }), {
    label: "Log slow queries",
    done: `Queries over ${seconds.value} s are logged`,
    form: errors,
    refresh: ["dbs/slowlog"],
    accepted: () => (editing.value = false),
  });
const off = (): void => void run("slowlog", (api) => api.delete("/dbs/slowlog"), { label: "Stop logging slow queries", done: "Slow queries are no longer logged", refresh: ["dbs/slowlog"] });
const empty = (): void =>
  void run("slowlog", (api) => api.post("/dbs/slowlog/clear"), {
    label: "Empty the slow query log",
    confirm: { title: "Empty the slow query log?", body: "The queries logged so far are deleted. New ones keep being logged.", action: "Empty the log", icon: Eraser },
    done: "The log is empty",
    refresh: ["dbs/slowlog", "dbs/slowlog/digest"],
  });
</script>

<template>
  <Remote v-slot="{ data }" :from="log" what="Slow queries" optional>
    <Section title="Slow queries" description="The queries of MariaDB or MySQL that take longer than a limit, grouped by shape: what to index, what to rewrite." flush>
      <template #actions>
        <Button v-if="!data.enabled" variant="outline" size="sm" :disabled="busy" @click="edit"><Power /> Turn on</Button>
        <template v-else>
          <SegmentedControl v-model="range" variant="plain" aria-label="Over the last" :options="['1h', '24h', '7d'].map((r) => ({ value: r, label: r }))" />
          <Button variant="outline" size="sm" :disabled="busy" @click="edit">Change the limit</Button>
        </template>
      </template>
      <div class="flex min-h-12 flex-wrap items-center gap-x-6 gap-y-1 px-5 py-2 text-[13px]">
        <Status :tone="data.enabled ? 'ok' : 'idle'">{{ data.enabled ? `Over ${data.seconds} s` : "Off" }}</Status>
        <template v-if="data.enabled">
          <span v-if="data.not_using_indexes" class="text-muted-foreground">And every query without an index</span>
          <span class="text-muted-foreground"><span class="font-mono text-[12.5px]">{{ size(data.size_bytes ?? 0) }}</span> logged</span>
          <span class="ml-auto flex gap-1">
            <Button v-if="data.size_bytes" variant="ghost" size="sm" :disabled="busy" @click="empty">Empty the log</Button>
            <Button variant="ghost" size="sm" :disabled="busy" @click="off">Turn off</Button>
          </span>
        </template>
        <span v-else class="text-muted-foreground">Turn it on when an app feels slow.</span>
      </div>
      <Remote v-if="data.enabled" v-slot="{ data: found }" :from="digest" what="The slowest queries" height="120px" bare>
        <p class="border-t px-5 py-3 text-[13px] text-muted-foreground">
          <template v-if="!found.queries">No slow query in the last {{ range }}.</template>
          <template v-else>{{ count(found.queries, "slow query", "slow queries") }} in the last {{ range }}, {{ count(Math.round(found.seconds), "second") }} in all. The costliest first.</template>
        </p>
        <ol>
          <li v-for="query in found.top ?? []" :key="query.fingerprint ?? query.query" class="border-t px-5 py-3">
            <CopyText :value="query.query" label="query" block />
            <p class="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
              <span><span class="font-mono text-foreground">{{ (num(query.count) ?? 0).toLocaleString("en-US") }}</span> times</span>
              <span><span class="font-mono text-foreground">{{ query.avg_seconds }} s</span> on average</span>
              <span><span class="font-mono text-foreground">{{ query.max_seconds }} s</span> at worst</span>
              <span v-if="query.database">in <span class="font-mono">{{ query.database }}</span></span>
              <AppLink v-if="query.app" :app="query.app" />
            </p>
            <p v-if="query.hint" class="mt-1.5 text-[13px] text-brand">{{ query.hint }}</p>
          </li>
        </ol>
      </Remote>
    </Section>
  </Remote>

  <FormDialog v-model:open="editing" title="Log slow queries" :action="log.data.value?.enabled ? 'Save' : 'Turn on'" :busy="busy" :errors="errors" :disabled="!/^\d{1,3}(\.\d{1,2})?$/.test(seconds) || Number(seconds) === 0" @submit="save">
    <Field v-slot="{ id, invalid }" label="Log queries that take longer than" hint="In seconds. 1 is a good start; 0.2 for an app that should be fast." :error="errors.fields.value.seconds">
      <Input :id="id" v-model="seconds" type="number" min="0.1" step="0.1" class="w-32" :aria-invalid="invalid" />
    </Field>
    <Check v-model="noIndex" label="Also every query that uses no index" hint="However fast. It logs a lot, so keep it on only for a while." />
  </FormDialog>
</template>
