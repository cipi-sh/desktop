<script setup lang="ts">
import { X } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InspectorFooter from "@/components/ui/InspectorFooter.vue";
import InspectorFrame from "@/components/ui/InspectorFrame.vue";

import CopyText from "../../ui/CopyText.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import RowMenu from "../../ui/RowMenu.vue";
import type { Action, Column, Row, Section } from "../api";
import { iconOf, nameOfRow } from "../lib/look";
import CellText from "./CellText.vue";

/** All there is to know and to do about one row. */
const props = defineProps<{ section: Section; row: Row | null; busy: boolean; plain: ReadonlySet<string> }>();
const emit = defineEmits<{ close: []; act: [Action] }>();

const name = computed(() => (props.row ? nameOfRow(props.section, props.row) : ""));
const text = (column: Column): string => props.row?.cells[column.name]?.text ?? "";
/** A value to read in full, however long: a cell of the list cuts it. */
const reads = (column: Column): boolean => (column.format === "text" || column.format === "mono") && text(column) !== "" && !props.row?.cells[column.name]?.href;
const copies = (column: Column): boolean => reads(column) && column.format === "mono" && text(column).length <= 48;

const actions = computed(() => props.section.actions.filter((a) => props.row?.actions.includes(a.key)));
const first = computed(() => {
  const doors = actions.value.filter((a) => a.opens !== null || (a.primary && !a.danger));
  return (doors.length ? doors : actions.value.filter((a) => !a.danger)).slice(0, 2);
});
const rest = computed(() =>
  actions.value.filter((a) => !first.value.includes(a)).map((a) => ({ label: a.label, icon: iconOf(a.icon), danger: a.danger, run: () => emit("act", a) })),
);
</script>

<template>
  <InspectorFrame mode="drawer" :shown="row !== null" :label="`Details of ${name}`" testid="provider-row" @close="emit('close')">
    <template v-if="row">
      <header class="flex items-start gap-3 border-b px-7 py-5">
        <div class="min-w-0 flex-1">
          <p class="eyebrow">{{ section.label }}</p>
          <h3 class="selectable mt-1 break-words font-display text-lg font-semibold leading-snug">{{ name }}</h3>
        </div>
        <Button variant="ghost" size="icon" class="-mr-2 size-8" aria-label="Close" @click="emit('close')"><X /></Button>
      </header>
      <div class="px-7 py-4">
        <Details>
          <DetailRow v-for="column in section.columns" :key="column.name" :label="column.label">
            <CopyText v-if="copies(column)" :value="text(column)" :label="column.label.toLowerCase()" />
            <span v-else-if="reads(column)" class="selectable whitespace-pre-wrap break-words" :class="column.format === 'mono' ? 'font-mono text-[12.5px]' : ''">{{ text(column) }}</span>
            <CellText v-else :cell="row.cells[column.name]" :column="column" :plain="plain.has(column.name)" />
          </DetailRow>
          <DetailRow label="ID" :value="row.id" copy />
        </Details>
      </div>
      <InspectorFooter v-if="actions.length">
        <RowMenu :name="name" :actions="rest" :busy="busy" />
        <Button v-for="action in first" :key="action.key" variant="outline" size="sm" :disabled="busy" @click="emit('act', action)">
          <component :is="iconOf(action.icon)" /> {{ action.label }}
        </Button>
      </InspectorFooter>
    </template>
  </InspectorFrame>
</template>
