<script setup lang="ts">
import CopyText from "../../../../ui/CopyText.vue";
import { useApp } from "../../useApp";

/** What stays at AWS after turning off, and the command that deletes it: only the server's shell can. */
defineProps<{ service: string }>();
const { name } = useApp();
</script>

<template>
  <p class="border-t pt-3.5 text-xs leading-relaxed text-muted-foreground"><slot /> To delete it for good, on the server: <CopyText class="align-bottom !text-[11.5px]" :value="`sudo cipi aws ${service} ${name} destroy --confirm=${name}`" label="the command" /></p>
</template>
