<script setup lang="ts">
import { ArrowRight } from "lucide-vue-next";
import { computed } from "vue";
import { useRouter } from "vue-router";

import { handOver } from "../lib/handover";
import { toolOf } from "../tools";

/** Where one goes from here, with what is here already in the other tool. */
export interface Step {
  tool: string;
  act: string;
  text: string;
}

const props = defineProps<{ steps: readonly Step[] }>();
const router = useRouter();
const shown = computed(() => props.steps.flatMap((step) => (toolOf(step.tool) && step.text ? [{ ...step, icon: toolOf(step.tool)!.icon, title: toolOf(step.tool)!.title }] : [])));

function go(step: Step): void {
  handOver(step.tool, step.text);
  void router.push(`/toolbox/${step.tool}`);
}
</script>

<template>
  <nav v-if="shown.length" class="flex flex-wrap items-center gap-2" aria-label="Next" data-testid="next">
    <span class="eyebrow mr-1">Next</span>
    <button
      v-for="step in shown"
      :key="`${step.tool} ${step.act}`"
      type="button"
      class="group/next flex h-8 items-center gap-2 border bg-card px-3 text-[13px] transition-colors hover:border-brand/60 hover:bg-selected"
      :title="`Opens ${step.title}`"
      @click="go(step)"
    >
      <component :is="step.icon" class="size-3.5 text-brand" aria-hidden="true" />
      {{ step.act }}
      <ArrowRight class="size-3.5 text-faint transition-transform group-hover/next:translate-x-0.5" aria-hidden="true" />
    </button>
  </nav>
</template>
