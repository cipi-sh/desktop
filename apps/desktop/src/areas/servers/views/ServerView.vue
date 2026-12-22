<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";

import ServerFrame from "./ServerFrame.vue";

/** One frame per server: going to another server starts its pages anew. */
const route = useRoute();
const id = computed(() => String(route.params.server));
</script>

<template>
  <ServerFrame :id="id" :key="id" />
</template>
