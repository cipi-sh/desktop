<script setup lang="ts">
import CopyText from "../../../../ui/CopyText.vue";
import DataTable from "../../../../ui/DataTable.vue";

/** Records to add at a DNS provider, each part ready to copy. */
defineProps<{ records: readonly { type?: string; name?: string; value?: string }[] }>();
const COLUMNS = [
  { key: "type", label: "Type", mono: true },
  { key: "name", label: "Name", mono: true },
  { key: "value", label: "Value", mono: true },
];
</script>

<template>
  <div class="border">
    <DataTable :rows="records" :columns="COLUMNS" :row-key="(r) => `${r.type}${r.name}`" label="DNS records">
      <template #type="{ row }">{{ row.type ?? "CNAME" }}</template>
      <template #name="{ row }"><CopyText :value="row.name ?? ''" label="the name" /></template>
      <template #value="{ row }"><CopyText :value="row.value ?? ''" label="the value" /></template>
    </DataTable>
  </div>
</template>
