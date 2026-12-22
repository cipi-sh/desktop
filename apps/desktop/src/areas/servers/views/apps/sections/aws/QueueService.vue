<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";

import DataTable from "../../../../ui/DataTable.vue";
import Field from "../../../../ui/Field.vue";
import TagInput from "../../../../ui/TagInput.vue";
import { number } from "../parts/numbers";
import Kept from "./Kept.vue";
import { queueProblem, type AppAws } from "./read";
import { useAws } from "./useAws";

const props = defineProps<{ aws: AppAws }>();
const { name, busy, set, unset } = useAws();
const queues = computed(() => props.aws.queues ?? null);
const on = computed(() => !!queues.value?.attached);

const names = ref<string[]>([]);
watch(() => queues.value?.names, (now) => (names.value = now?.length ? [...now] : ["default"]), { immediate: true });
const changed = computed(() => names.value.join() !== (queues.value?.names ?? []).join());
const save = (): Promise<boolean> =>
  set("queues", { names: names.value }, `Run the jobs of ${name} on SQS`, on.value ? "Its queues are set" : "Its jobs run on SQS", {
    title: on.value ? `Change the queues of ${name}?` : `Run the jobs of ${name} on SQS?`,
    body: on.value ? "The workers are restarted. A queue taken away stays at SQS with its jobs." : "Jobs that already wait on the server's queue stay there. Let the workers finish them first.",
    action: on.value ? "Change them" : "Use SQS",
    calm: true,
  });
const turnOff = (): Promise<boolean> =>
  unset("queues", `Put the jobs of ${name} back on the server`, "Its jobs run on the server's queue again", {
    title: `Put the jobs of ${name} back on the server's queue?`,
    body: "The queues at SQS stay, with the jobs that still wait on them.",
    action: "Turn it off",
    calm: true,
  });
const COLUMNS = [
  { key: "queue", label: "Queue", mono: true },
  { key: "name", label: "At SQS", mono: true, from: "lg" as const },
  { key: "waiting", label: "Waiting", align: "right" as const },
  { key: "in_flight", label: "Being run", align: "right" as const },
];
const said = (value: number | null | undefined): string => (value == null ? "-" : number(value));
</script>

<template>
  <div v-if="queues?.queues?.length" class="border">
    <DataTable :rows="queues.queues" :columns="COLUMNS" :row-key="(q) => q.queue" label="Queues at SQS">
      <template #queue="{ row }">{{ row.queue }}<span v-if="row.queue === queues.queues?.[0]?.queue && row.queue !== 'default'" class="ml-2 font-sans text-xs text-muted-foreground">the default one</span></template>
      <template #waiting="{ row }">{{ said(row.waiting) }}</template>
      <template #in_flight="{ row }">{{ said(row.in_flight) }}</template>
    </DataTable>
  </div>
  <p v-if="!queues" class="max-w-[640px] text-[13px] leading-relaxed text-muted-foreground">Queues of its own. A job that fails five times is set aside for 14 days in a queue beside it.{{ aws.target === "laravel" ? " It does not work with Horizon." : "" }}</p>
  <div class="max-w-[560px] space-y-4">
    <Field v-slot="{ id }" label="Queues" hint="The first one is the default queue. Up to ten.">
      <TagInput :id="id" v-model="names" label="Queues" placeholder="default" :check="queueProblem" :max="10" />
    </Field>
    <div class="flex flex-wrap gap-2">
      <Button v-if="!on || changed" variant="outline" size="sm" :disabled="busy() || !names.length" @click="save">{{ on ? "Save the queues" : queues ? "Turn it on again" : "Use SQS" }}</Button>
      <Button v-if="on" variant="outline" size="sm" :disabled="busy()" @click="turnOff">Turn it off</Button>
    </div>
  </div>
  <Kept v-if="queues && !on" service="queues">The queues at SQS are still there, with their jobs.</Kept>
</template>
