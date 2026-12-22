<script setup lang="ts">
import { onMounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import type { IpcError } from "@/ipc/client";

import { sshSaveSnippet, type Snippet } from "../api";
import { useSsh } from "../useSsh";

/** Writes a snippet in place. */
const props = defineProps<{
  snippet: Snippet;
  /** The connection at hand: the snippet can be for it only. */
  connection?: { id: string; name: string } | null;
}>();
const emit = defineEmits<{ done: [] }>();

const name = ref(props.snippet.name);
const command = ref(props.snippet.command);
const everywhere = ref(props.snippet.connection_id === null);
const problem = ref("");
const busy = ref(false);
const field = ref<InstanceType<typeof Input> | null>(null);
onMounted(() => field.value?.focus());

async function save(): Promise<void> {
  if (busy.value || !command.value.trim()) return;
  busy.value = true;
  try {
    await sshSaveSnippet({
      ...props.snippet,
      name: name.value.trim() || command.value.trim().split("\n")[0],
      command: command.value,
      connection_id: everywhere.value ? null : (props.snippet.connection_id ?? props.connection?.id ?? null),
    });
    await useSsh().refresh();
    emit("done");
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="space-y-2.5 border bg-background p-3" @submit.prevent="save" @keydown.esc.stop="emit('done')">
    <Input ref="field" v-model="name" placeholder="Name" aria-label="Name" class="h-8 text-[13px]" />
    <textarea
      v-model="command"
      rows="3"
      spellcheck="false"
      placeholder="tail -f /var/log/nginx/error.log"
      aria-label="Command"
      class="block w-full resize-y border border-input bg-transparent px-3 py-2 font-mono text-xs leading-relaxed"
      @keydown.meta.enter.prevent="save"
      @keydown.ctrl.enter.prevent="save"
    />
    <label v-if="connection || snippet.connection_id" class="flex cursor-pointer items-center gap-2 text-xs">
      <input v-model="everywhere" type="checkbox" class="accent-[hsl(var(--brand))]" />
      Show it on every connection
    </label>
    <p v-if="problem" role="alert" class="text-xs text-destructive">{{ problem }}</p>
    <div class="flex items-center gap-2">
      <Button type="submit" variant="outline" size="sm" :disabled="busy || !command.trim()">Save snippet</Button>
      <Button variant="ghost" size="sm" @click="emit('done')">Cancel</Button>
    </div>
  </form>
</template>
