<script setup lang="ts">
import { computed } from "vue";

import { segment } from "../../api";
import type { App } from "./app";
import { provideApp } from "./useApp";

/** Gives the section inside it the app it is about. */
const props = defineProps<{ app: App; name: string; dataKey: string }>();

provideApp({
  name: props.name,
  app: computed(() => props.app),
  key: props.dataKey,
  path: (...rest) => ["/apps", segment(props.name), ...rest.map(segment)].join("/"),
  data: (name) => `${props.dataKey}/${name}`,
});
</script>

<template><slot /></template>
