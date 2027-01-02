<script setup lang="ts">
import Modal from "@/components/ui/Modal.vue";

import Accounts from "./Accounts.vue";
import type { Agent, ReadyAccount } from "./api";

/** The accounts of the assistants, from a conversation: one of them is used there. */
defineProps<{ open: boolean; agent: Agent }>();
const emit = defineEmits<{ "update:open": [boolean]; use: [account: ReadyAccount] }>();
</script>

<template>
  <Modal :open="open" title="Assistants" size="lg" @update:open="emit('update:open', $event)">
    <Accounts :agent="agent" usable data-testid="accounts-dialog" @use="emit('use', $event), emit('update:open', false)" @leave="emit('update:open', false)" />
  </Modal>
</template>
