<script setup lang="ts">
import { Search, Undo2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import Check from "../../ui/Check.vue";
import Remote from "../../ui/Remote.vue";
import SaveBar from "../../ui/SaveBar.vue";
import Section from "../../ui/Section.vue";
import { useActions, useServerData } from "../../useServer";

interface Trigger {
  id: string;
  label?: string;
  category?: string;
  enabled?: boolean;
}

/** Which events notify at all. A channel may then take only some of them. */
const triggers = useServerData("notifications/triggers", (api) => api.get<{ triggers: Trigger[] }>("/notifications/triggers"));
const { run, isBusy } = useActions();

const all = computed(() => triggers.data.value?.triggers ?? []);
const edits = ref<Record<string, boolean>>({});
const isOn = (t: Trigger): boolean => edits.value[t.id] ?? t.enabled !== false;
const changed = computed(() => all.value.filter((t) => t.id in edits.value && edits.value[t.id] !== (t.enabled !== false)));
const on = computed(() => all.value.filter(isOn).length);

const wanted = ref("");
const groups = computed(() => {
  const q = wanted.value.trim().toLowerCase();
  const found = new Map<string, Trigger[]>();
  for (const t of all.value) {
    const group = t.category || "Other";
    if (q && ![t.id, t.label, group].some((v) => v?.toLowerCase().includes(q))) continue;
    found.set(group, [...(found.get(group) ?? []), t]);
  }
  return [...found].map(([name, list]) => ({ name, list, on: list.filter(isOn).length }));
});
function set(list: readonly Trigger[], value: boolean): void {
  edits.value = { ...edits.value, ...Object.fromEntries(list.map((t) => [t.id, value])) };
}

const save = (): void =>
  void run("notifications/triggers", (api) => api.put("/notifications/triggers", { triggers: Object.fromEntries(changed.value.map((t) => [t.id, isOn(t)])) }), {
    label: "Save the events",
    done: "Events saved",
    refresh: ["notifications/triggers"],
    after: () => (edits.value = {}),
  });
const reset = (): void =>
  void run("notifications/triggers", (api) => api.post("/notifications/triggers/reset"), {
    label: "Go back to the default events",
    confirm: { title: "Go back to the default events?", body: "Every event notifies again, as on a new server.", action: "Use the defaults", calm: true, icon: Undo2 },
    done: "Every event is on again",
    refresh: ["notifications/triggers"],
    after: () => (edits.value = {}),
  });
</script>

<template>
  <Section title="Events" :description="`What is worth a notification: ${on} of ${all.length} are on. The others are still written in the server's events.log.`" flush>
    <template #actions>
      <div class="relative w-48">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <Input v-model="wanted" class="h-8 pl-8 text-[13px]" placeholder="Find an event" aria-label="Find an event" />
      </div>
      <Button variant="outline" size="sm" :disabled="isBusy('notifications/triggers')" @click="reset"><Undo2 /> Defaults</Button>
    </template>
    <Remote :from="triggers" what="Events" height="280px" bare>
      <div v-for="group in groups" :key="group.name" class="border-b px-5 py-4 last:border-b-0">
        <div class="mb-3 flex items-center gap-3">
          <h4 class="eyebrow">{{ group.name }}</h4>
          <span class="font-mono text-xs text-faint">{{ group.on }} of {{ group.list.length }}</span>
          <button type="button" class="ml-auto text-xs text-brand underline-offset-4 hover:underline" @click="set(group.list, group.on < group.list.length)">{{ group.on < group.list.length ? "Turn all on" : "Turn all off" }}</button>
        </div>
        <div class="grid gap-x-6 gap-y-2.5 md:grid-cols-2 xl:grid-cols-3">
          <Check v-for="t in group.list" :key="t.id" :model-value="isOn(t)" :label="t.label || t.id" @update:model-value="set([t], $event)">
            <span class="font-mono" :class="changed.includes(t) ? 'text-brand' : ''">{{ t.id }}{{ changed.includes(t) ? ", not saved" : "" }}</span>
          </Check>
        </div>
      </div>
      <p v-if="!groups.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">No event matches.</p>
    </Remote>
  </Section>
  <SaveBar :count="changed.length" noun="event" action="Save events" :busy="isBusy('notifications/triggers')" @save="save" @discard="edits = {}" />
</template>
