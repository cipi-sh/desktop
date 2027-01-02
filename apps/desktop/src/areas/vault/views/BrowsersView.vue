<script setup lang="ts">
import PageHeader from "@/components/PageHeader.vue";

import BrowsersPanel from "../components/BrowsersPanel.vue";
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Passwords in the browsers" />
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-[760px] px-6 py-7"><BrowsersPanel /></div>
    </div>
  </div>
</template>
