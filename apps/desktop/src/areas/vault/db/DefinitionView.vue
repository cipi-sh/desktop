<script setup lang="ts">
import { Copy, FileCode2 } from "lucide-vue-next";
import { ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import type { IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";

import { dbDefinition, type DbObject } from "./api";
import SqlEditor from "./SqlEditor.vue";
import { openQuery, type Workspace } from "./workspace";

/** The SQL that makes a table, a view, a routine or a trigger. */
const props = defineProps<{ ws: Workspace; database: string; object: DbObject; name: string }>();

const text = ref<string | null>(null);
const error = ref<string | null>(null);

async function load(): Promise<void> {
  const object = JSON.stringify(props.object);
  error.value = null;
  try {
    const found = await dbDefinition(props.ws.id, props.database, props.object);
    if (object === JSON.stringify(props.object)) text.value = found;
  } catch (e) {
    if (object === JSON.stringify(props.object)) error.value = (e as IpcError).message;
  }
}
watch(
  () => JSON.stringify([props.database, props.object]),
  () => {
    text.value = null;
    void load();
  },
  { immediate: true },
);
defineExpose({ refresh: load });
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col bg-card">
    <AsyncState v-if="text === null || error" :loading="!error" :error="error" pad="py-16 px-6" @retry="load" />
    <template v-else>
      <div class="min-h-0 flex-1"><SqlEditor :model-value="text" :engine="ws.opened?.engine" readonly :label="`Definition of ${name}`" /></div>
      <div class="flex h-10 shrink-0 items-center gap-1 border-t bg-background px-3">
        <Button variant="ghost" class="h-7 px-2.5 text-[12px]" @click="copyWithToast(text, { title: 'Copied the SQL' })">
          <Copy class="!size-3.5" /> Copy
        </Button>
        <Button variant="ghost" class="h-7 px-2.5 text-[12px]" @click="openQuery(ws, { text: text ?? '', title: name })">
          <FileCode2 class="!size-3.5" /> Open in a query
        </Button>
      </div>
    </template>
  </div>
</template>
