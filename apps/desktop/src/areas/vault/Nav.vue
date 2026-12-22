<script setup lang="ts">
import { KeyRound } from "lucide-vue-next";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
</script>

<template>
  <NavPanel title="Vault">
    <NavGroup :items="[{ to: '/vault', label: 'Vault', icon: KeyRound }]" />
  </NavPanel>
</template>
