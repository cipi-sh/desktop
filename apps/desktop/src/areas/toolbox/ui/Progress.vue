<script setup lang="ts">
import Spinner from "@/components/ui/Spinner.vue";

/** What is being done at this moment, for what takes more than a blink. */
defineProps<{ step: string }>();
</script>

<template>
  <div class="border bg-card" role="status" data-testid="progress">
    <div class="h-0.5 overflow-hidden bg-secondary"><div class="h-full w-full animate-pulse bg-live" /></div>
    <p class="flex items-center gap-2.5 px-4 py-2.5 text-[13px]"><Spinner class="size-4" /> {{ step }}</p>
  </div>
</template>
