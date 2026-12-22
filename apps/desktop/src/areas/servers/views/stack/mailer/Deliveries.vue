<script setup lang="ts">
import { RefreshCw, Send, Trash2 } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../../api";
import { ago, count, fullDate, size } from "../../../lib/format";
import { deliveryState, type Delivery, type MailUser, type Waiting } from "../../../lib/mailer";
import DataTable from "../../../ui/DataTable.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { useStored } from "../../../useStored";

const { run, isBusy } = useActions();
const users = useServerData("mailer/users", async (api) => (await api.get<{ users?: MailUser[] }>("/mailer/users")).users ?? []);
const queue = useServerData("mailer/queue", async (api) => (await api.get<{ messages?: Waiting[] }>("/mailer/queue")).messages ?? []);
const hours = useStored<"24" | "72" | "168">("mailer.hours", "24");
const log = useServerData("mailer/log", (api) => api.get<{ totals?: Record<string, number>; deliveries?: Delivery[] }>("/mailer/log", { query: { hours: hours.value, lines: 200 } }));
watch(hours, () => void log.refresh());

const filter = ref("");
const only = ref<"all" | "problems">("all");
const deliveries = computed(() => {
  const words = filter.value.trim().toLowerCase();
  return (log.data.value?.deliveries ?? []).filter((d) => (only.value === "all" || d.status !== "sent") && (!words || `${d.from} ${d.to} ${d.detail ?? ""}`.toLowerCase().includes(words)));
});
const totals = computed(() => log.data.value?.totals ?? {});

const errors = useFormErrors(["from", "to"]);
const from = ref("");
const to = ref("");
const sender = computed({ get: () => from.value || (users.data.value?.[0]?.user ?? ""), set: (v: string) => (from.value = v) });
const test = (): void =>
  void run("mailer/test", (api) => api.post("/mailer/test", { from: sender.value, to: to.value.trim() }), {
    label: "Send a test message",
    done: `Test message sent to ${to.value.trim()}`,
    form: errors,
    refresh: ["mailer/log", "mailer/queue", "mailer"],
  });

const REFRESH = ["mailer/queue", "mailer/log", "mailer"];
const flush = (): void => void run("mailer/queue", (api) => api.post("/mailer/queue/flush"), { label: "Try the waiting messages", done: "Every waiting message is being tried again", refresh: REFRESH });
const clear = (): void =>
  void run("mailer/queue", (api) => api.delete("/mailer/queue"), {
    label: "Delete the waiting messages",
    confirm: { title: `Delete ${count(queue.data.value?.length ?? 0, "waiting message")}?`, body: "None of them will be delivered, and their senders are not told.", action: "Delete all", icon: Trash2 },
    done: "Nothing waits any more",
    refresh: REFRESH,
  });
const drop = (m: Waiting): void =>
  void run("mailer/queue", (api) => api.delete(`/mailer/queue/${segment(m.id)}`), { label: "Delete the message", confirm: { title: `Delete the message to ${m.to.join(", ")}?`, body: "It will not be delivered, and its sender is not told.", action: "Delete message", icon: Trash2 }, done: "Message deleted", refresh: REFRESH });
</script>

<template>
  <Section title="Waiting" description="The server of the recipient said to try later. They are tried again for five days." :count="queue.data.value?.length" flush>
    <template v-if="queue.data.value?.length" #actions>
      <Button variant="outline" size="sm" :disabled="isBusy('mailer/queue')" @click="flush"><RefreshCw /> Try now</Button>
      <Button variant="outline" size="sm" :disabled="isBusy('mailer/queue')" @click="clear"><Trash2 /> Delete all</Button>
    </template>
    <Remote v-slot="{ data }" :from="queue" what="Waiting messages" height="100px" bare>
      <DataTable
        label="Waiting messages"
        :rows="data"
        :row-key="(m) => m.id"
        empty="Nothing waits."
        :columns="[
          { key: 'to', label: 'To' },
          { key: 'reason', label: 'Why it waits' },
          { key: 'at', label: 'Since', from: 'md' },
          { key: 'actions', label: '', align: 'right', class: 'w-24' },
        ]"
      >
        <template #to="{ row }"><span class="font-medium">{{ row.to.join(", ") }}</span><span class="block text-xs text-muted-foreground">from {{ row.from }}, {{ size(row.size) }}</span></template>
        <template #reason="{ row }"><span class="selectable break-words font-mono text-xs text-muted-foreground">{{ row.reason || "-" }}</span></template>
        <template #at="{ row }"><span class="whitespace-nowrap text-muted-foreground" :title="fullDate(row.at)">{{ ago(row.at) }}</span></template>
        <template #actions="{ row }"><Button variant="ghost" size="sm" :disabled="isBusy('mailer/queue')" @click="drop(row)">Delete</Button></template>
      </DataTable>
    </Remote>
  </Section>
  <Section title="Send a test" description="A short message as one of the users. Then look at it below, and in the mailbox it went to.">
    <form class="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" @submit.prevent="test">
      <Field v-slot="{ id }" label="From" :error="errors.fields.value.from"><Select :id="id" v-model="sender" class="h-9 w-full" aria-label="From" :options="(users.data.value ?? []).map((u) => ({ value: u.user, label: u.user }))" /></Field>
      <Field v-slot="{ id, invalid }" label="To" :error="errors.fields.value.to ?? errors.message.value"><Input :id="id" v-model="to" type="email" placeholder="you@example.com" :aria-invalid="invalid" /></Field>
      <Button type="submit" variant="outline" class="mt-[26px]" :disabled="!sender || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(to.trim()) || isBusy('mailer/test')"><Send /> Send test</Button>
    </form>
  </Section>
  <Section title="Delivered" flush>
    <template #description>What happened to each message: {{ totals.sent ?? 0 }} delivered, {{ totals.deferred ?? 0 }} to be tried again, {{ totals.bounced ?? 0 }} refused.</template>
    <template #actions>
      <Select v-model="hours" aria-label="Period" :options="[{ value: '24', label: 'Last 24 hours' }, { value: '72', label: 'Last 3 days' }, { value: '168', label: 'Last 7 days' }]" />
      <Button variant="outline" size="sm" :disabled="log.refreshing.value" @click="log.refresh()"><RefreshCw :class="log.refreshing.value ? 'animate-spin' : ''" /> Refresh</Button>
    </template>
    <div class="flex items-center gap-2 border-b px-5 py-2.5">
      <Input v-model="filter" class="h-8 max-w-[320px] text-[13px]" placeholder="Filter by address or answer" aria-label="Filter the deliveries" />
      <Select v-model="only" aria-label="Which" :options="[{ value: 'all', label: 'All' }, { value: 'problems', label: 'Not delivered' }]" />
    </div>
    <Remote v-slot="{}" :from="log" what="Deliveries" height="200px" bare>
      <DataTable
        label="Deliveries"
        :rows="deliveries"
        :row-key="(d) => `${d.id}-${d.to}-${d.at}`"
        :empty="filter || only !== 'all' ? 'No delivery matches.' : 'No message in this period.'"
        :columns="[
          { key: 'status', label: 'State', class: 'w-40' },
          { key: 'to', label: 'To' },
          { key: 'detail', label: 'Answer', from: 'lg' },
          { key: 'at', label: 'When', align: 'right' },
        ]"
      >
        <template #status="{ row }"><Status :tone="deliveryState(row.status).tone">{{ deliveryState(row.status).word }}</Status></template>
        <template #to="{ row }"><span class="font-medium">{{ row.to }}</span><span class="block text-xs text-muted-foreground">from {{ row.from }}</span></template>
        <template #detail="{ row }"><span class="selectable break-words font-mono text-xs text-muted-foreground" :title="row.relay ?? undefined">{{ row.detail || "-" }}</span></template>
        <template #at="{ row }"><span class="whitespace-nowrap text-muted-foreground" :title="fullDate(row.at)">{{ ago(row.at) }}</span></template>
      </DataTable>
    </Remote>
  </Section>
</template>
