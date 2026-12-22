<script setup lang="ts">
import { ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import CheckRow from "./CheckRow.vue";
import { parseLocalId } from "./engines";
import { saveQuery } from "./queries";
import type { QueryTab, Workspace } from "./workspace";

const props = defineProps<{ ws: Workspace; tab: QueryTab }>();
const emit = defineEmits<{ close: [] }>();

const local = parseLocalId(props.ws.id) !== null;
const name = ref(/^Query \d+$/.test(props.tab.title) ? "" : props.tab.title);
const everywhere = ref(local);
const busy = ref(false);

async function submit(): Promise<void> {
  if (!name.value.trim() || busy.value) return;
  busy.value = true;
  const saved = await saveQuery(props.ws, props.tab, name.value.trim(), everywhere.value);
  busy.value = false;
  if (saved) emit("close");
}
</script>

<template>
  <DialogFrame :open="true" title="Save the query" width="md" @update:open="emit('close')">
    <form id="save-query" class="space-y-4" @submit.prevent="submit">
      <div>
        <label class="mb-1.5 block text-[13px] font-medium" for="query-name">Name</label>
        <Input id="query-name" v-model="name" autofocus placeholder="Orders waiting for payment" autocomplete="off" />
      </div>
      <CheckRow
        v-model="everywhere"
        :disabled="local"
        label="Show it on every connection"
        :hint="local ? 'A service of this computer has no place of its own in the vault.' : `Otherwise only on ${ws.opened?.name}.`"
      />
    </form>
    <template #footer-start>Kept in the vault, encrypted.</template>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button type="submit" form="save-query" :disabled="!name.trim() || busy"><Spinner v-if="busy" class="!size-3.5 text-current" /> Save</Button>
    </template>
  </DialogFrame>
</template>
