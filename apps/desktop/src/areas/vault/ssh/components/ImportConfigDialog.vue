<script setup lang="ts">
import { computed, ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Select from "@/components/ui/Select.vue";
import { useVault } from "@/areas/vault/useVault";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { sshConfigHosts, sshConfigImport, type ConfigHost } from "../api";
import { address, plural } from "../lib";
import { useSsh } from "../useSsh";

/** Copies hosts of `~/.ssh/config` into the vault. The file is not touched. */
const open = defineModel<boolean>("open", { required: true });

const { projects } = useVault();
const hosts = ref<ConfigHost[] | null>(null);
const chosen = ref<string[]>([]);
const project = ref("");
const busy = ref(false);
const problem = ref("");

async function read(): Promise<void> {
  hosts.value = null;
  problem.value = "";
  try {
    hosts.value = await sshConfigHosts();
    chosen.value = hosts.value.filter((h) => !h.saved).map((h) => h.alias);
  } catch (e) {
    problem.value = (e as IpcError).message;
  }
}
watch(open, (isOpen) => isOpen && void read(), { immediate: true });

const fresh = computed(() => (hosts.value ?? []).filter((h) => !h.saved));
const all = computed({
  get: () => fresh.value.length > 0 && chosen.value.length === fresh.value.length,
  set: (on) => (chosen.value = on ? fresh.value.map((h) => h.alias) : []),
});
const options = computed(() => [
  { value: "", label: "No project" },
  ...projects.value.map((p) => ({ value: p.id, label: p.name })),
]);

async function bring(): Promise<void> {
  if (busy.value || !chosen.value.length) return;
  busy.value = true;
  try {
    const made = await sshConfigImport(chosen.value, project.value || null);
    await useSsh().refresh();
    useToast().success(`Imported ${plural(made, "connection")}`);
    open.value = false;
  } catch (e) {
    useToast().error("Couldn't import", (e as IpcError).message);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame v-model:open="open" title="Import from ~/.ssh/config" width="lg">
    <AsyncState
      :loading="hosts === null && !problem"
      :error="problem"
      :empty="hosts?.length === 0"
      @retry="read"
    >
      <template #empty>
        <p class="py-8 text-center text-[13px] text-muted-foreground">
          There is no host in ~/.ssh/config, or there is no such file.
        </p>
      </template>
      <div class="flex items-center gap-3 pb-2 text-[13px]">
        <label class="flex cursor-pointer items-center gap-2.5">
          <input v-model="all" type="checkbox" :disabled="fresh.length === 0" class="accent-[hsl(var(--brand))]" />
          {{ plural(chosen.length, "host") }} chosen
        </label>
      </div>
      <ul class="max-h-[340px] overflow-y-auto border">
        <li v-for="host in hosts" :key="host.alias" class="border-b last:border-b-0">
          <label
            :class="[
              'flex items-center gap-3 px-3 py-2',
              host.saved ? 'text-faint' : 'cursor-pointer hover:bg-accent/60',
            ]"
          >
            <input
              v-model="chosen"
              type="checkbox"
              :value="host.alias"
              :disabled="host.saved"
              class="accent-[hsl(var(--brand))]"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-medium">{{ host.alias }}</span>
              <span class="block truncate font-mono text-xs text-muted-foreground">
                {{ address(host) }}<template v-if="host.jump.length"> via {{ host.jump.join(", ") }}</template>
              </span>
            </span>
            <span v-if="host.saved" class="shrink-0 text-xs">In the vault</span>
          </label>
        </li>
      </ul>
      <div v-if="projects.length" class="mt-4 flex items-center gap-3 text-[13px]">
        <span class="font-medium">Project</span>
        <Select v-model="project" :options="options" aria-label="Project" class="min-w-[200px]" />
      </div>
    </AsyncState>
    <template #footer-start>Your config file stays as it is.</template>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button :disabled="busy || !chosen.length" @click="bring">Import</Button>
    </template>
  </DialogFrame>
</template>
