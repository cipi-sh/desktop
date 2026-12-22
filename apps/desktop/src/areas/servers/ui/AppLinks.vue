<script setup lang="ts">
import AppLink from "./AppLink.vue";

/** The apps something is used by. */
defineProps<{ apps: readonly string[]; none?: string }>();
</script>

<template>
  <span v-if="apps.length" class="flex flex-wrap gap-x-3 gap-y-0.5"><AppLink v-for="app in apps" :key="app" :app="app" /></span>
  <span v-else class="text-faint">{{ none ?? "None" }}</span>
</template>
