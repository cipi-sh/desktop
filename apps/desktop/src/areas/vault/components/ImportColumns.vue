<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import { vaultImportColumns, type ImportColumn, type VaultImport } from "../api";
import { COLUMNS } from "../transfer";

/** Says what each column of an unknown CSV is; Cipi's guess is already in. */
const props = defineProps<{ state: VaultImport }>();
const emit = defineEmits<{ next: [VaultImport] }>();

const columns = ref<ImportColumn[]>(props.state.columns.map((c) => c.column));
const busy = ref(false);
const failure = ref("");

/** One column can only be the one name, the one password… */
const MANY: ReadonlySet<ImportColumn> = new Set(["ignore", "field", "hidden_field", "url", "notes", "tags"]);
const twice = computed(() => {
  const seen = new Set<ImportColumn>();
  for (const column of columns.value) {
    if (!MANY.has(column) && seen.has(column)) return COLUMNS.find((c) => c.value === column)?.label ?? column;
    seen.add(column);
  }
  return null;
});
const nothing = computed(() => columns.value.every((column) => column === "ignore"));

async function next(): Promise<void> {
  busy.value = true;
  failure.value = "";
  try {
    emit("next", await vaultImportColumns(columns.value));
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="max-w-[820px]" data-testid="import-columns" @submit.prevent="next">
    <h3 class="font-display text-lg font-bold tracking-tight">What is in each column?</h3>
    <p class="mt-1 text-[13.5px] text-muted-foreground">
      Cipi does not know this file, so it guessed from the names of the columns. The samples hide what looks secret.
    </p>
    <table class="mt-4 w-full table-fixed border bg-card text-left text-[13px]">
      <thead class="border-b bg-muted text-xs text-muted-foreground">
        <tr>
          <th class="w-[30%] px-3.5 py-2 font-medium">Column</th>
          <th class="px-3.5 py-2 font-medium">First entry</th>
          <th class="w-[230px] px-3.5 py-2 font-medium">Goes to</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(column, n) in state.columns" :key="n" class="border-b last:border-b-0">
          <td class="truncate px-3.5 py-1.5 font-medium">{{ column.header }}</td>
          <td class="truncate px-3.5 py-1.5 font-mono text-xs text-muted-foreground">{{ column.sample }}</td>
          <td class="px-3.5 py-1.5">
            <Select
              class="w-full"
              :class="columns[n] === 'ignore' && 'text-muted-foreground'"
              :aria-label="`What ${column.header} is`"
              :model-value="columns[n]"
              :options="COLUMNS"
              @update:model-value="columns[n] = $event"
            />
          </td>
        </tr>
      </tbody>
    </table>
    <InfoBanner v-if="twice" variant="warning" class="mt-3">Two columns are the {{ twice.toLowerCase() }}. Keep one of them.</InfoBanner>
    <InfoBanner v-else-if="failure" variant="destructive" class="mt-3">{{ failure }}</InfoBanner>
    <Button type="submit" class="mt-4" :disabled="busy || nothing || twice !== null">
      <Spinner v-if="busy" class="!size-3.5" /> Show what it would add
    </Button>
  </form>
</template>
