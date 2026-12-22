<script setup lang="ts">
import type { HTMLAttributes } from "vue";

import { cn } from "@/lib/utils";

import type { Engine } from "../api";
import { ENGINES } from "./engines";

/** An engine's two letters in a square, for lists where names repeat. */
const props = defineProps<{ engine: Engine; class?: HTMLAttributes["class"] }>();
</script>

<template>
  <span
    :class="cn('grid size-8 shrink-0 place-items-center border bg-muted font-mono text-[12px] font-semibold tracking-tight', props.class)"
    :title="ENGINES[engine].label"
    :aria-label="ENGINES[engine].label"
    role="img"
    >{{ ENGINES[engine].mark }}</span
  >
</template>
