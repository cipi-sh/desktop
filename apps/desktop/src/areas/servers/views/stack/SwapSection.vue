<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Switch from "@/components/ui/Switch.vue";

import { sizeOf } from "../../lib/format";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Gauge from "../../ui/Gauge.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

interface Swap {
  file: string;
  exists: boolean;
  enabled: boolean;
  size_mb: number;
  total_mb: number;
  used_mb: number;
  swappiness: number | null;
  ram_mb: number;
}

const swap = useServerData("swap", (api) => api.get<Swap>("/swap"));
const { run, isBusy } = useActions();
const errors = useFormErrors(["size", "value"]);
const busy = computed(() => isBusy("swap"));

const editing = ref<"size" | "swappiness" | null>(null);
const typed = ref("");
function edit(what: "size" | "swappiness"): void {
  const s = swap.data.value;
  errors.clear();
  typed.value = what === "size" ? `${Math.max(1, Math.round((s?.size_mb || 2048) / 1024))}G` : String(s?.swappiness ?? 10);
  editing.value = what;
}
const valid = computed(() => (editing.value === "size" ? /^[1-9]\d{0,5}[MG]$/i.test(typed.value.trim()) : /^\d{1,3}$/.test(typed.value.trim()) && Number(typed.value) <= 100));

function save(): void {
  const size = editing.value === "size";
  void run("swap", (api) => (size ? api.put("/swap/size", { size: typed.value.trim().toUpperCase() }) : api.put("/swap/swappiness", { value: Number(typed.value) })), {
    label: size ? `Make the swap ${typed.value.trim().toUpperCase()}` : `Set swappiness to ${typed.value}`,
    form: errors,
    refresh: ["swap"],
    accepted: () => (editing.value = null),
  });
}
const turn = (on: boolean): void =>
  void run("swap", (api) => api.put("/swap", { enabled: on }), {
    label: on ? "Turn on swap" : "Turn off swap",
    confirm: on ? undefined : { title: "Turn off swap?", body: "What is in it goes back to memory. With too little free memory, processes can be stopped. The file is kept.", action: "Turn off swap" },
    refresh: ["swap"],
  });
</script>

<template>
  <Remote v-slot="{ data }" :from="swap" what="Swap" optional>
    <Section title="Swap" description="Disk used when memory runs out: slower, but a build or a peak slows down instead of stopping something.">
      <template #actions>
        <span class="text-[13px] text-muted-foreground">{{ data.enabled ? "On" : "Off" }}</span>
        <Switch v-if="data.exists" :model-value="data.enabled" :disabled="busy" aria-label="Swap" @update:model-value="turn" />
      </template>
      <Gauge v-if="data.enabled" class="mb-3 max-w-md" label="In use" :percent="data.total_mb ? (data.used_mb / data.total_mb) * 100 : 0" :detail="sizeOf(data.used_mb, data.total_mb)" />
      <Details>
        <DetailRow label="Size" :value="data.exists ? sizeOf(data.size_mb, data.size_mb).split(' / ')[1] : 'No swap file'" mono>
          <template #action><Button variant="outline" size="sm" :disabled="busy" @click="edit('size')">{{ data.exists ? "Resize" : "Create" }}</Button></template>
        </DetailRow>
        <DetailRow label="Swappiness" :value="data.swappiness" mono hint="Low keeps memory first">
          <template #action><Button variant="outline" size="sm" :disabled="busy" @click="edit('swappiness')">Change</Button></template>
        </DetailRow>
        <DetailRow v-if="data.exists" label="File" :value="data.file" mono />
      </Details>
    </Section>
  </Remote>
  <FormDialog
    :open="editing !== null"
    :title="editing === 'size' ? 'Size of the swap' : 'Swappiness'"
    :action="editing === 'size' ? 'Resize' : 'Save'"
    :busy="busy"
    :disabled="!valid"
    :errors="errors"
    @update:open="editing = null"
    @submit="save"
  >
    <Field v-if="editing === 'size'" v-slot="{ id, invalid }" label="Size" hint="Such as 2G or 512M. What is in swap goes back to memory first: on a busy server, do it at a quiet hour." :error="errors.fields.value.size">
      <Input :id="id" v-model="typed" class="w-32 font-mono" :aria-invalid="invalid" />
    </Field>
    <Field v-else v-slot="{ id, invalid }" label="Swappiness" hint="From 0 to 100. A low number uses swap only when memory is nearly full; 10 suits a server." :error="errors.fields.value.value">
      <Input :id="id" v-model="typed" type="number" min="0" max="100" class="w-32 font-mono" :aria-invalid="invalid" />
    </Field>
  </FormDialog>
</template>
