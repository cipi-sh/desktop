<script setup lang="ts">
/** Rows of a label and its value. Fill it with `DetailRow`. */
defineProps<{ columns?: 1 | 2 }>();
</script>

<template>
  <dl :class="columns === 2 ? 'grid gap-x-8 lg:grid-cols-2' : ''"><slot /></dl>
</template>
