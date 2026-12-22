<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { cn, humaniseBytes } from "@/lib/utils";

import { dbObjects, type TableEntry } from "./api";
import type { Workspace } from "./workspace";

/** All the tables of a database, or some. Empty stands for all of them. */
type Ref = Pick<TableEntry, "schema" | "name">;
const props = defineProps<{ modelValue: Ref[]; ws: Workspace; database: string }>();
const emit = defineEmits<{ "update:modelValue": [Ref[]] }>();

const some = ref(props.modelValue.length > 0);
const tables = ref<TableEntry[]>([]);
onMounted(async () => {
  const known = props.database === props.ws.database ? props.ws.objects : null;
  const objects = known ?? (await dbObjects(props.ws.id, props.database).catch(() => null));
  tables.value = (objects?.tables ?? []).filter((t) => t.kind === "table");
});
const same = (a: Ref, b: Ref): boolean => a.schema === b.schema && a.name === b.name;
const picked = (t: Ref): boolean => props.modelValue.some((p) => same(p, t));
const labelOf = (t: Ref): string => (t.schema && t.schema !== "public" ? `${t.schema}.${t.name}` : t.name);
const size = computed(() => tables.value.filter((t) => !some.value || picked(t)).reduce((n, t) => n + (t.size ?? 0), 0));

function toggle({ schema, name }: TableEntry): void {
  const without = props.modelValue.filter((p) => !same(p, { schema, name }));
  emit("update:modelValue", without.length === props.modelValue.length ? [...without, { schema, name }] : without);
}
function choose(which: string): void {
  some.value = which === "some";
  emit("update:modelValue", []);
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between gap-3">
      <SegmentedControl
        :model-value="some ? 'some' : 'all'"
        :options="[{ value: 'all', label: 'Every table' }, { value: 'some', label: 'Some tables' }]"
        variant="plain"
        size="md"
        aria-label="Tables"
        @update:model-value="choose"
      />
      <span v-if="size" class="font-mono text-xs text-faint">about {{ humaniseBytes(size) }}</span>
    </div>
    <div v-if="some" class="mt-3 grid max-h-52 grid-cols-2 overflow-y-auto border">
      <label v-for="t in tables" :key="`${t.schema}.${t.name}`" :class="cn('flex h-8 min-w-0 cursor-pointer items-center gap-2 px-2.5 font-mono text-[12px] hover:bg-muted', picked(t) && 'bg-selected')">
        <input type="checkbox" class="size-3.5 shrink-0 accent-[hsl(var(--brand))]" :checked="picked(t)" @change="toggle(t)" />
        <span class="truncate" :title="labelOf(t)">{{ labelOf(t) }}</span>
      </label>
    </div>
    <p v-if="some && !modelValue.length" class="mt-1.5 text-xs text-muted-foreground">Nothing is picked, so every table is taken.</p>
  </div>
</template>
