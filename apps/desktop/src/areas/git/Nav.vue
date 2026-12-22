<script setup lang="ts">
import { GitBranch } from "lucide-vue-next";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
</script>

<template>
  <NavPanel title="Git">
    <NavGroup :items="[{ to: '/git', label: 'Git', icon: GitBranch }]" />
  </NavPanel>
</template>
