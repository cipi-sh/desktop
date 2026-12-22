<script setup lang="ts">
import { reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import { pickOpenFile, pickSaveFile } from "@/ipc/client";

import { ask } from "../ask";
import CheckRow from "../CheckRow.vue";
import { useJobs } from "../jobs";
import type { Workspace } from "../workspace";
import { patternOf, redisSpace } from "./store";

/** Keys to a file, or from one. */
const props = defineProps<{ ws: Workspace; direction: "export" | "import" }>();
const emit = defineEmits<{ close: [] }>();
const jobs = useJobs();
const space = redisSpace(props.ws);
const form = reactive({ pattern: space.search.trim() ? patternOf(space.search) : "*", replace: false });
const busy = ref(false);

async function start(): Promise<void> {
  const { name, environment } = props.ws.opened!;
  const path = props.direction === "export" ? await pickSaveFile(`redis-${space.database}.ndjson`) : await pickOpenFile();
  if (!path) return;
  if (props.direction === "import" && environment === "production") {
    const yes = await ask({ title: `Import into ${name}, in production?`, body: "The keys of the file are written to it.", confirmLabel: "Import them", tone: "danger", typeName: name });
    if (!yes) return;
  }
  busy.value = true;
  const task = props.direction === "export" ? ({ type: "export_keys", pattern: form.pattern || "*", path } as const) : ({ type: "import_keys", path, replace: form.replace } as const);
  const started = await jobs.start(props.ws.id, String(space.database), task);
  busy.value = false;
  if (started) emit("close");
}
</script>

<template>
  <DialogFrame :open="true" :title="direction === 'export' ? 'Export keys' : 'Import keys'" width="md" @update:open="emit('close')">
    <div v-if="direction === 'export'">
      <label class="mb-1.5 block text-[13px] font-medium" for="keys-pattern">Keys</label>
      <Input id="keys-pattern" v-model="form.pattern" class="font-mono text-[13px]" spellcheck="false" autocomplete="off" />
      <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">* stands for every key. Each one becomes a line of the file, with its value and when it expires, for this app to import again.</p>
    </div>
    <div v-else class="space-y-4">
      <p class="text-[13px] leading-relaxed text-muted-foreground">Takes a file that Cipi exported, into database {{ space.database }}.</p>
      <CheckRow v-model="form.replace" label="Replace keys that are already there" hint="Otherwise they are left as they are, and counted at the end." />
    </div>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button :disabled="busy" @click="start">{{ direction === "export" ? "Choose where to save" : "Choose the file" }}</Button>
    </template>
  </DialogFrame>
</template>
