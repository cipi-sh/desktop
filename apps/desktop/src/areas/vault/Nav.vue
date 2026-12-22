<script setup lang="ts">
import { Database, KeyRound, SquareTerminal } from "lucide-vue-next";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
</script>

<template>
  <NavPanel title="Vault">
    <NavGroup
      :items="[
        { to: '/vault', label: 'All items', icon: KeyRound, exact: true },
        { to: '/vault/ssh', label: 'SSH', icon: SquareTerminal },
        { to: '/vault/databases', label: 'Databases', icon: Database },
      ]"
    />
  </NavPanel>
</template>
