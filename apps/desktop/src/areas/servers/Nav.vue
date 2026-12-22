<script setup lang="ts">
import { Server } from "lucide-vue-next";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
</script>

<template>
  <NavPanel title="Servers">
    <NavGroup :items="[{ to: '/servers', label: 'Servers', icon: Server }]" />
  </NavPanel>
</template>
