<script setup lang="ts">
import { computed } from "vue";

import type { Strength } from "../api";

/** How strong a password is: five steps and a word. */
const props = defineProps<{ strength: Strength }>();

const STEPS: Strength[] = ["terrible", "weak", "fair", "good", "strong"];
const WORDS: Record<Strength, string> = {
  terrible: "Very weak",
  weak: "Weak",
  fair: "Fair",
  good: "Good",
  strong: "Strong",
};
const step = computed(() => STEPS.indexOf(props.strength));
const tone = computed(() => (step.value < 2 ? "bg-destructive" : step.value === 2 ? "bg-warning" : "bg-live"));
</script>

<template>
  <span class="inline-flex items-center gap-2 text-xs text-muted-foreground" data-testid="strength">
    <span class="flex gap-0.5" aria-hidden="true">
      <span v-for="(_, n) in STEPS" :key="n" class="h-1.5 w-3.5" :class="n <= step ? tone : 'bg-input/60'" />
    </span>
    <span :class="step < 2 && 'font-medium text-destructive'">{{ WORDS[strength] }}</span>
  </span>
</template>
