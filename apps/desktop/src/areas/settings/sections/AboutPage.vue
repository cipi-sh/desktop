<script setup lang="ts">
import { ref } from "vue";

import AboutSection from "@/components/AboutSection.vue";
import DiagnosticsDialog from "@/components/settings/DiagnosticsDialog.vue";
import EngineCredit from "@/components/settings/EngineCredit.vue";
import GuiLogsDialog from "@/components/settings/GuiLogsDialog.vue";
import { useAboutRequests, useUpdateCheck } from "@/composables/useUpdateCheck";

const updates = useUpdateCheck();
useAboutRequests(() => void updates.refreshCached());
const logsOpen = ref(false);
const diagnosticsOpen = ref(false);
</script>

<template>
  <div class="space-y-6">
    <AboutSection :updates="updates" @logs="logsOpen = true" @diagnostics="diagnosticsOpen = true" />
    <EngineCredit />
    <GuiLogsDialog v-model:open="logsOpen" />
    <DiagnosticsDialog v-model:open="diagnosticsOpen" />
  </div>
</template>
