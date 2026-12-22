<script setup lang="ts">
import { CircleCheck } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Combobox from "@/components/ui/Combobox.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";

import { sshInstallKey } from "../api";
import { useAttempt } from "../attempt";
import { address } from "../lib";
import { useSsh, type SshKeyItem } from "../useSsh";
import ConnectProgress from "./ConnectProgress.vue";

/** Adds a public key to a server, signing in the way the server knows now. */
const props = defineProps<{ keyItem: SshKeyItem }>();
const open = defineModel<boolean>("open", { required: true });

const { connections } = useSsh();
const target = ref<string | null>(null);
const result = ref<"added" | "present" | null>(null);
const { attempt, start, answer, trust, cancel } = useAttempt((id, onEvent) =>
  sshInstallKey(props.keyItem.id, { kind: "item", id: target.value ?? "" }, id, onEvent),
);
const running = computed(() => attempt.state === "running");
const server = computed(() => connections.value.find((c) => c.id === target.value));
const options = computed(() =>
  connections.value.map((c) => ({ value: c.id, label: c.name, sublabel: address(c) })),
);

watch(open, (isOpen) => {
  if (!isOpen) cancel();
  else {
    target.value = null;
    result.value = null;
    attempt.state = "idle";
  }
});
watch(target, () => {
  result.value = null;
  attempt.state = "idle";
});

const install = async (): Promise<void> => void (result.value = await start());
const accept = async (): Promise<void> => void (result.value = await trust());
</script>

<template>
  <DialogFrame v-model:open="open" :title="`Install ${keyItem.name} on a server`" width="lg">
    <p class="text-[13px] leading-relaxed text-muted-foreground">
      Cipi signs in the way it does now and adds the public key to
      <span class="font-mono text-foreground">~/.ssh/authorized_keys</span>. After that, the server lets the key in.
    </p>
    <div class="mt-4">
      <p class="mb-1.5 text-[13px] font-medium">Server</p>
      <Combobox
        v-model="target"
        :options="options"
        :disabled="running"
        placeholder="Choose a connection"
        search-placeholder="Search connections"
        empty-text="No connection by that name"
        aria-label="Server"
      />
    </div>
    <ConnectProgress
      v-if="attempt.state !== 'idle' && !result"
      class="mt-5"
      :attempt="attempt"
      @answer="answer"
      @trust="accept"
    />
    <div v-if="result" class="mt-5 flex items-start gap-2.5 border bg-background p-3.5 text-[13px]" role="status">
      <CircleCheck class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
      <p>
        <template v-if="result === 'added'">The key is on {{ server?.name }}.</template>
        <template v-else>{{ server?.name }} already had this key. Nothing was changed.</template>
      </p>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ result ? "Done" : "Cancel" }}</Button>
      <Button v-if="!result" :disabled="!target || running" @click="install">Install key</Button>
    </template>
  </DialogFrame>
</template>
