<script setup lang="ts">
/** The figures a page opens with, in one frame. */
withDefaults(defineProps<{ columns?: 3 | 4 | 6 }>(), { columns: 4 });
</script>

<template>
  <div class="overflow-hidden border">
    <div class="-mb-px -mr-px grid" :class="{ 'grid-cols-3': columns === 3, 'grid-cols-2 lg:grid-cols-4': columns === 4, 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6': columns === 6 }"><slot /></div>
  </div>
</template>
