<script setup lang="ts">
import { LayoutGrid } from "lucide-vue-next";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";

import { GROUPS, toolsOf } from "./tools";
</script>

<template>
  <NavPanel title="Toolbox">
    <NavGroup :items="[{ to: '/toolbox', label: 'All tools', icon: LayoutGrid, exact: true }]" />
    <NavGroup
      v-for="group in GROUPS"
      :key="group.id"
      :label="group.title"
      :items="toolsOf(group.id).map((t) => ({ to: `/toolbox/${t.id}`, label: t.title, icon: t.icon }))"
    />
  </NavPanel>
</template>
