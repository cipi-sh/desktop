<script setup lang="ts">
import { computed } from "vue";

import { segment } from "../../api";
import { useActions } from "../../useServer";
import type { App } from "./app";
import { provideApp } from "./useApp";

/** Gives the section inside it the app it is about, and reads again what that
 *  section has read. */
const props = defineProps<{ app: App; name: string; dataKey: string }>();
const { refresh } = useActions();
const read = new Set<string>();

provideApp({
  name: props.name,
  app: computed(() => props.app),
  key: props.dataKey,
  path: (...rest) => ["/apps", segment(props.name), ...rest.map(segment)].join("/"),
  data: (name) => {
    read.add(`${props.dataKey}/${name}`);
    return `${props.dataKey}/${name}`;
  },
});

defineExpose({ refresh: () => refresh(...read) });
</script>

<template><slot /></template>
