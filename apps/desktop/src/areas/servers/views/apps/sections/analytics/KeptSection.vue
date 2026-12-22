<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import Check from "../../../../ui/Check.vue";
import Field from "../../../../ui/Field.vue";
import FormDialog from "../../../../ui/FormDialog.vue";
import RowMenu from "../../../../ui/RowMenu.vue";
import Section from "../../../../ui/Section.vue";
import { useActions } from "../../../../useServer";
import { useApp } from "../../useApp";
import KeptForm from "./KeptForm.vue";
import type { Kept } from "./read";

/** What is kept of the visitors, and the ways to delete it. */
const props = defineProps<{ kept: Kept }>();
const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const key = data("analytics");
const refresh = ["analytics", key];

const next = ref<{ retention: number; ip_days: number; returning_days: number; anonymize: boolean; changed: boolean; valid: boolean } | null>(null);
const busy = computed(() => isBusy(key));

const YEAR_AGO = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
const deleting = ref(false);
const before = ref(YEAR_AGO);
const turningOff = ref(false);
const purge = ref(false);

function save(): void {
  if (!next.value) return;
  const { retention, ip_days, returning_days, anonymize } = next.value;
  void run(key, (api) => api.put(path("analytics"), { settings: { retention, ip_days, returning_days, anonymize } }), { label: "Save what is kept", done: "Saved", refresh });
}
function deleteOlder(): void {
  void run(key, (api) => api.post(path("analytics", "purge"), { before: before.value }), {
    label: `Delete the counts of ${name} before ${before.value}`,
    done: "Older days deleted",
    refresh,
    accepted: () => (deleting.value = false),
  });
}
function turnOff(): void {
  void run(key, (api) => api.delete(path("analytics"), { query: { purge: purge.value } }), { label: `Turn off analytics for ${name}`, done: "Analytics is off", refresh, accepted: () => (turningOff.value = false) });
}
</script>

<template>
  <Section title="What is kept">
    <template #actions>
      <RowMenu
        name="analytics"
        :busy="busy"
        :actions="[
          { label: 'Delete older days…', run: () => (deleting = true) },
          { label: 'Turn analytics off…', run: () => (turningOff = true), danger: true },
        ]"
      />
    </template>
    <form @submit.prevent="save">
      <KeptForm :kept="props.kept" @change="next = $event" />
      <div v-if="next?.changed" class="mt-5 flex justify-end border-t pt-4">
        <Button type="submit" size="sm" :disabled="busy || !next.valid">Save</Button>
      </div>
    </form>
  </Section>

  <FormDialog v-model:open="deleting" title="Delete older days" :action="`Delete the days before ${before}`" danger :busy="busy" :disabled="!before" @submit="deleteOlder">
    <Field v-slot="{ id }" label="Delete the days before" hint="They cannot be brought back. The days from this one on stay.">
      <Input :id="id" v-model="before" type="date" :max="today" />
    </Field>
  </FormDialog>
  <FormDialog v-model:open="turningOff" title="Turn analytics off?" :action="purge ? 'Turn off and delete' : 'Turn off'" danger :busy="busy" @submit="turnOff">
    <p class="text-[13px] leading-relaxed text-muted-foreground">Nothing more is counted for {{ name }}. What was counted stays readable here.</p>
    <Check v-model="purge" label="Delete what was counted too" hint="It cannot be brought back." />
  </FormDialog>
</template>
