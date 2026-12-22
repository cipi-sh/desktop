<script setup lang="ts">
import { ChevronDown } from "lucide-vue-next";
import { useId, type Component } from "vue";

import Status from "../../../../ui/Status.vue";
import { STATES, type State } from "./read";

/** One service: a line that says what it holds, opened to change it. */
defineProps<{ icon: Component; title: string; provider: string; state: State; summary?: string; problem?: string; open: boolean }>();
defineEmits<{ "update:open": [boolean] }>();
const id = useId();
</script>

<template>
  <section class="border-b last:border-b-0">
    <h3>
      <button
        type="button"
        class="flex w-full items-center gap-4 px-5 py-3.5 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        :aria-expanded="open"
        :aria-controls="id"
        @click="$emit('update:open', !open)"
      >
        <component :is="icon" class="size-[18px] shrink-0" :class="state === 'on' ? 'text-brand' : 'text-faint'" aria-hidden="true" />
        <span class="w-36 shrink-0"><span class="block text-[13.5px] font-medium">{{ title }}</span><span class="block text-xs text-muted-foreground">{{ provider }}</span></span>
        <span class="min-w-0 flex-1 truncate font-mono text-[12.5px] text-muted-foreground">{{ summary }}</span>
        <Status class="shrink-0" :tone="problem ? 'warn' : STATES[state].tone">{{ problem || STATES[state].word }}</Status>
        <ChevronDown class="size-4 shrink-0 text-faint transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true" />
      </button>
    </h3>
    <div v-if="open" :id="id" class="space-y-5 px-5 pb-6 pt-1 md:pl-[54px]"><slot /></div>
  </section>
</template>
