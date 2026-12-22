<script setup lang="ts">
import { RouterLink } from "vue-router";

import { useServer } from "../useServer";

/** The name of an app of this server, which opens its page, or one of its sections. */
defineProps<{ app: string; section?: string }>();
const { id } = useServer();
</script>

<template>
  <RouterLink
    :to="`/servers/${id}/apps/${encodeURIComponent(app)}${section ? `/${section}` : ''}`"
    class="font-medium underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    ><slot>{{ app }}</slot></RouterLink
  >
</template>
