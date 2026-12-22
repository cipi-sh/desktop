<script setup lang="ts">
import PageHeader from "@/components/PageHeader.vue";

import VaultGate from "@/areas/vault/VaultGate.vue";
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Databases" />
    <VaultGate />
  </div>
</template>
