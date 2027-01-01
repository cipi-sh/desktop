<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { ref } from "vue";

/** What is there for who wants it, and out of the way of who does not. */
defineProps<{ title: string; text?: string; count: number }>();
const open = ref(false);
</script>

<template>
  <section>
    <button type="button" class="flex w-full items-center gap-2 py-1.5 text-left text-[13.5px] hover:text-foreground" :aria-expanded="open" @click="open = !open"><ChevronRight class="size-4 shrink-0 text-faint transition-transform" :class="open && 'rotate-90'" aria-hidden="true" /><span class="font-medium">{{ title }}</span><span class="font-mono text-[12px] text-faint">{{ count }}</span></button>
    <div v-if="open" class="mt-1"><p v-if="text" class="mb-2 pl-6 text-[13px] text-muted-foreground">{{ text }}</p><slot /></div>
  </section>
</template>
