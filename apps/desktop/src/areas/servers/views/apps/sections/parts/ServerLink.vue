<script setup lang="ts">
import { RouterLink } from "vue-router";

import { useServer } from "../../../../useServer";

/** To a page of the whole server, where something this section needs is set. */
defineProps<{ to: string }>();
const { id } = useServer();
</script>

<template>
  <RouterLink :to="`/servers/${id}/${to}`" class="font-medium text-foreground underline underline-offset-4 hover:text-brand"><slot /></RouterLink>
</template>
