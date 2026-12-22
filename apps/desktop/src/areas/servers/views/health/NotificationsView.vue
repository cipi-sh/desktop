<script setup lang="ts">
import { Pause, Pencil, Play, Plus, Send, Trash2 } from "lucide-vue-next";
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";

import { answerOf, segment } from "../../api";
import { channelEvents, channelTarget, channelType, URGENT, type Channel } from "../../lib/channels";
import { str } from "../../lib/format";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";
import ChannelDialog from "./ChannelDialog.vue";
import NotificationTriggers from "./NotificationTriggers.vue";
import WrittenAs from "./WrittenAs.vue";

interface Notifications {
  channels: Channel[];
  categories?: { id: string; label: string; triggers?: number }[];
  settings?: Record<string, unknown> | null;
}
type Outcome = { ok?: boolean; message?: string } | undefined;

const notifications = useServerData("notifications", (api) => api.get<Notifications>("/notifications"));
const { run, isBusy } = useActions();
const channels = computed(() => notifications.data.value?.channels ?? []);
const categories = computed(() => notifications.data.value?.categories ?? []);
const editing = ref<Channel | "new" | null>(null);
const tests = reactive<Record<string, { ok: boolean; message: string }>>({});

function received(c: Channel): string {
  const events = channelEvents(c);
  if (!events) return "Everything";
  return events.map((e) => (e === URGENT ? "Urgent" : (categories.value.find((k) => k.id === e)?.label ?? e))).join(", ");
}
function tested(id: string, outcome: Outcome): void {
  if (outcome) tests[id] = { ok: outcome.ok !== false, message: str(outcome.message) };
}

const test = (id: string): void =>
  void run(`channel/${id}`, (api) => api.post(`/notifications/channels/${segment(id)}/test`), {
    label: id === "all" ? "Test every channel" : `Test ${id}`,
    accepted: (reply) => {
      const each = answerOf<{ channels?: Record<string, Outcome> }>(reply).channels;
      if (each && typeof each === "object") for (const [key, outcome] of Object.entries(each)) tested(key, outcome);
      else for (const c of id === "all" ? channels.value.filter((c) => c.enabled !== false) : [{ id }]) tested(c.id, answerOf<Outcome>(reply));
    },
  });
const toggle = (c: Channel): void =>
  void run(`channel/${c.id}`, (api) => api.post(`/notifications/channels/${segment(c.id)}/${c.enabled === false ? "enable" : "disable"}`), {
    label: c.enabled === false ? `Turn on ${c.id}` : `Pause ${c.id}`,
    done: c.enabled === false ? `${c.id} is on` : `${c.id} is paused: nothing is sent to it`,
    refresh: ["notifications"],
  });
const remove = (c: Channel): void =>
  void run(`channel/${c.id}`, (api) => api.delete(`/notifications/channels/${segment(c.id)}`), {
    label: `Remove ${c.id}`,
    confirm: { title: `Remove the channel ${c.id}?`, body: "Its settings and its secrets are deleted from the server.", action: "Remove channel", icon: Trash2 },
    done: `${c.id} removed`,
    refresh: ["notifications"],
  });
</script>

<template>
  <ServerPage title="Notifications" :refreshing="notifications.refreshing.value" @refresh="notifications.refresh()">
    <Remote v-slot="{ data }" :from="notifications" what="Notifications" height="220px">
      <Section title="Channels" description="Where this server writes when something happens: a deploy that failed, a disk that fills up, a login." flush>
        <template #actions>
          <Button v-if="channels.length > 1" variant="outline" size="sm" :disabled="isBusy('channel/all')" @click="test('all')"><Send /> Test all</Button>
          <Button size="sm" @click="editing = 'new'"><Plus /> Add channel</Button>
        </template>
        <DataTable
          label="Notification channels"
          :rows="channels"
          :row-key="(c) => c.id"
          :dim="(c) => c.enabled === false"
          :columns="[
            { key: 'id', label: 'Channel' },
            { key: 'target', label: 'Sends to' },
            { key: 'events', label: 'Receives', from: 'md' },
            { key: 'state', label: 'State' },
            { key: 'actions', label: '', align: 'right', class: 'w-14' },
          ]"
        >
          <template #id="{ row }"><span class="font-medium">{{ channelType(row.type)?.label ?? row.type }}</span><span class="block font-mono text-xs text-muted-foreground">{{ row.id }}</span></template>
          <template #target="{ row }"><span class="selectable block max-w-[34ch] xl:max-w-[48ch] truncate font-mono text-[12.5px]" :title="channelTarget(row)">{{ channelTarget(row) }}</span></template>
          <template #events="{ row }">{{ received(row) }}</template>
          <template #state="{ row }">
            <Status v-if="isBusy(`channel/${row.id}`) || isBusy('channel/all')" tone="idle">Sending</Status>
            <Status v-else-if="tests[row.id]" :tone="tests[row.id]?.ok ? 'ok' : 'bad'" :title="tests[row.id]?.message">{{ tests[row.id]?.ok ? "Test sent" : `Test failed: ${tests[row.id]?.message}` }}</Status>
            <Status v-else :tone="row.enabled === false ? 'idle' : 'ok'">{{ row.enabled === false ? "Paused" : "On" }}</Status>
          </template>
          <template #actions="{ row }">
            <RowMenu
              :name="row.id"
              :busy="isBusy(`channel/${row.id}`)"
              :actions="[
                { label: 'Send a test', icon: Send, run: () => test(row.id) },
                { label: 'Edit', icon: Pencil, run: () => (editing = row) },
                { label: row.enabled === false ? 'Turn on' : 'Pause', icon: row.enabled === false ? Play : Pause, run: () => toggle(row) },
                { label: 'Remove', icon: Trash2, danger: true, run: () => remove(row) },
              ]"
            />
          </template>
          <template #empty>
            <p class="font-medium">Nobody is notified</p>
            <p class="mt-1 text-muted-foreground">What happens is only written in /var/log/cipi/events.log. Add a chat, an email or a phone.</p>
          </template>
        </DataTable>
      </Section>
      <WrittenAs v-if="data.settings" :settings="data.settings" />
      <NotificationTriggers />
      <ChannelDialog v-if="editing" :channel="editing === 'new' ? null : editing" :channels="channels" :categories="categories" @close="editing = null" @tested="tested" />
    </Remote>
  </ServerPage>
</template>
