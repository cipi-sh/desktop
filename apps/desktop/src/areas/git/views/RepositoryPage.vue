<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";

import RepositoryView from "./RepositoryView.vue";

/** The router keeps a page while only its params change; a repository is a page
 *  of its own. */
const route = useRoute();
const id = computed(() => String(route.params.repo ?? ""));
const tab = computed(() => String(route.params.tab || "changes"));
</script>

<template>
  <RepositoryView v-if="id" :id="id" :key="id" :tab="tab" />
</template>
