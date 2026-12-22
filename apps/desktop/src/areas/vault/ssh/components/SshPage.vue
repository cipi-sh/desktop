<script setup lang="ts">
import PageHeader from "@/components/PageHeader.vue";
import VaultGate from "@/areas/vault/VaultGate.vue";

import SshTabs from "./SshTabs.vue";

/** The frame of every SSH page: the toolbar, the tabs, and what is under them
 *  once the vault is open. */
defineProps<{ title: string }>();
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="title">
      <template #actions><slot name="actions" /></template>
    </PageHeader>
    <SshTabs />
    <div class="min-h-0 flex-1">
      <VaultGate><slot /></VaultGate>
    </div>
  </div>
</template>
