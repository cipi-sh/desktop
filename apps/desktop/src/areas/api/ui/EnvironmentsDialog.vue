<script setup lang="ts">
import { Copy, Plus, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import { useToast } from "@/composables/useToast";

import type { Environment } from "../lib/model";
import { useApi } from "../store";
import VariableRows from "./VariableRows.vue";

/** The same variables with other values: here, staging, live. */
const emit = defineEmits<{ close: [] }>();
const api = useApi();
const at = ref(api.workspace.environment ?? api.workspace.environments[0]?.id ?? "");
const current = computed(() => api.workspace.environments.find((e) => e.id === at.value) ?? null);

function add(from?: Environment): void {
  // A new one starts with the names that the collections use: only the values are to be written.
  const names = new Map(api.workspace.collections.flatMap((c) => c.variables.map((v) => [v.name, v] as const)));
  const was = api.workspace.environment;
  const made = api.addEnvironment(from ? `${from.name} copy` : "New environment", (from?.variables ?? [...names.values()]).map((v) => ({ ...v, value: from && !v.secret ? v.value : "" })));
  if (was) api.workspace.environment = was;
  at.value = made.id;
}
function drop(e: Environment): void {
  const { environments } = api.workspace;
  const place = environments.indexOf(e);
  environments.splice(place, 1);
  const used = api.workspace.environment === e.id;
  if (used) api.workspace.environment = null;
  at.value = environments[0]?.id ?? "";
  useToast().info(`${e.name} was removed`, undefined, 8000, { label: "Undo", run: () => (environments.splice(place, 0, e), used && (api.workspace.environment = e.id)) });
}
</script>

<template>
  <DialogFrame open title="Environments" width="xl" @update:open="emit('close')">
    <p class="mb-4 text-[13.5px] text-muted-foreground">The same requests with other values: this computer, staging, live. An environment's value is used before the collection's.</p>
    <div class="flex min-h-72 gap-5">
      <div class="w-52 shrink-0">
        <ul class="border"><li v-for="e in api.workspace.environments" :key="e.id"><button type="button" class="flex h-9 w-full items-center gap-2 border-l-[3px] px-3 text-left text-[13.5px]" :class="e.id === at ? 'border-live bg-selected font-medium' : 'border-transparent hover:bg-secondary'" @click="at = e.id"><span class="min-w-0 flex-1 truncate">{{ e.name }}</span><span v-if="e.id === api.workspace.environment" class="text-[12px] text-brand">in use</span></button></li></ul>
        <Button variant="ghost" size="sm" class="mt-2" data-testid="add-environment" @click="add()"><Plus />Add one</Button>
      </div>
      <div v-if="current" class="min-w-0 flex-1">
        <div class="mb-3 flex gap-2">
          <Input :model-value="current.name" aria-label="Name of the environment" @update:model-value="(name) => (current!.name = name)" />
          <Button v-if="current.id !== api.workspace.environment" variant="outline" class="shrink-0" @click="api.workspace.environment = current.id">Use it</Button>
          <Button variant="ghost" size="icon" class="shrink-0 text-muted-foreground" aria-label="Duplicate" title="Duplicate" @click="add(current)"><Copy /></Button>
          <Button variant="ghost" size="icon" class="shrink-0 text-muted-foreground" aria-label="Remove" title="Remove" @click="drop(current)"><Trash2 /></Button>
        </div>
        <VariableRows v-model="current.variables" />
        <p class="mt-3 text-[13px] text-muted-foreground">Write <code class="font-mono text-[12.5px]" v-text="'{{name}}'" /> in an address, a header or a body to use one. Secrets stay in the secret store of this computer.</p>
      </div>
      <p v-else class="flex-1 self-center text-center text-[13.5px] text-muted-foreground">No environment yet. Without one, the collection's own values are used.</p>
    </div>
    <template #footer><Button @click="emit('close')">Done</Button></template>
  </DialogFrame>
</template>
