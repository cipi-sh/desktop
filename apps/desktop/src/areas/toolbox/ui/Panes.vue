<script setup lang="ts">
/** What goes in and what comes out, side by side and as tall as each other. In a
 *  narrow window one is under the other. `short` leaves room for more below. */
defineProps<{ short?: boolean }>();
</script>

<template>
  <div class="grid gap-5 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]" :class="short ? 'lg:h-72' : 'lg:h-[max(20rem,calc(100vh-16.5rem))]'"><slot /></div>
</template>
