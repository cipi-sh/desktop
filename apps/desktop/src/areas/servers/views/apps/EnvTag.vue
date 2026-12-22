<script setup lang="ts">
import { computed } from "vue";

/** The environment of an app. Production stands out: it is the one to be
 *  careful with. */
const props = defineProps<{ env: string }>();
const production = computed(() => props.env === "production");
</script>

<template>
  <span
    class="inline-flex h-[18px] shrink-0 items-center border px-1.5 font-mono text-[11px] leading-none"
    :class="production ? 'border-foreground/70 text-foreground' : 'text-muted-foreground'"
    title="Environment"
    >{{ env }}</span
  >
</template>
