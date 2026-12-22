<script setup lang="ts">
import { computed, ref, watch } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";

import { importableServers, importServers, toServerError, type Importable } from "../api";
import { count } from "../lib/format";
import Check from "../ui/Check.vue";
import FormDialog from "../ui/FormDialog.vue";
import { useFormErrors } from "../useServer";
import { useServers } from "../useServers";

/** Takes the servers that cipi-cli knows on this computer, tokens included. */
const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const { refresh } = useServers();
const errors = useFormErrors();
const found = ref<Importable[] | null>(null);
const chosen = ref<string[]>([]);
const busy = ref(false);
const usable = computed(() => (found.value ?? []).filter((p) => p.problem === null));

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    found.value = null;
    errors.clear();
    try {
      found.value = await importableServers();
      chosen.value = usable.value.map((p) => p.name);
    } catch (e) {
      found.value = [];
      errors.set(toServerError(e));
    }
  },
  { immediate: true },
);

function toggle(name: string, on: boolean): void {
  chosen.value = on ? [...chosen.value, name] : chosen.value.filter((n) => n !== name);
}

async function submit(): Promise<void> {
  busy.value = true;
  errors.clear();
  try {
    const added = await importServers(chosen.value);
    await refresh();
    emit("update:open", false);
    useToast().success(`${count(added.length, "server")} imported`, added.map((s) => s.name).join(", "));
  } catch (e) {
    errors.set(toServerError(e));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <FormDialog
    :open="open"
    title="Import from cipi-cli"
    :action="chosen.length > 1 ? `Import ${chosen.length} servers` : 'Import server'"
    :busy="busy"
    :disabled="chosen.length === 0"
    :errors="errors"
    @update:open="emit('update:open', $event)"
    @submit="submit"
  >
    <p class="text-[13px] leading-relaxed text-muted-foreground">These profiles are in cipi-cli on this computer and not in the app yet. Both will share them from now on.</p>
    <div v-if="found === null" class="grid h-28 place-items-center border bg-background"><Spinner class="size-5" /></div>
    <InfoBanner v-else-if="found.length === 0 && !errors.message.value">cipi-cli has no profile the app does not know. New ones show here after you run cipi-cli's own login.</InfoBanner>
    <ul v-else-if="found.length" class="max-h-72 divide-y overflow-y-auto border">
      <li v-for="profile in found" :key="profile.name" class="px-3.5 py-2.5">
        <Check :model-value="chosen.includes(profile.name)" :label="profile.name" :disabled="profile.problem !== null" @update:model-value="toggle(profile.name, $event)">
          <span class="font-mono">{{ profile.url }}</span>
          <span v-if="profile.problem" class="mt-0.5 block text-warning">{{ profile.problem }}</span>
        </Check>
      </li>
    </ul>
  </FormDialog>
</template>
