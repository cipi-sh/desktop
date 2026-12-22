<script setup lang="ts">
import { computed } from "vue";

import AppFrame from "./AppFrame.vue";

/** One frame per app: going to another app starts its page anew. */
const props = defineProps<{ app: string; section?: string }>();
const section = computed(() => props.section || "overview");
</script>

<template>
  <AppFrame :key="app" :name="app" :section="section" />
</template>
