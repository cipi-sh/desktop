<script setup lang="ts">
import dark from "@/assets/cipi-logo-dark.svg";
import light from "@/assets/cipi-logo.svg";

/** The horizontal logo, in the version made for the current theme. At least 80px wide. */
withDefaults(defineProps<{ width?: number }>(), { width: 113 });
</script>

<template>
  <span class="inline-flex shrink-0">
    <img :src="light" alt="Cipi" :width="width" class="dark:hidden" />
    <img :src="dark" alt="Cipi" :width="width" class="hidden dark:block" />
  </span>
</template>
