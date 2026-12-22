<script setup lang="ts">
import { RouterLink } from "vue-router";

import { useServer } from "../../useServer";
import { useApp } from "./useApp";

/** Goes to another section of the same app. */
defineProps<{ section: string }>();
const { id } = useServer();
const { name } = useApp();
</script>

<template>
  <RouterLink :to="{ name: 'server-app', params: { server: id, app: name, section } }" replace class="text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground hover:decoration-current"><slot /></RouterLink>
</template>
