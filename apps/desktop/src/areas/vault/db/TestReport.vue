<script setup lang="ts">
import { Check, Minus, X } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { cn } from "@/lib/utils";

import type { Report, Stage } from "./api";
import { ENGINES } from "./engines";
import { seconds } from "./jobs";
import { sshStep } from "./sshStep";

/** How far a connection got, step by step, and what to do where it stopped. */
const props = defineProps<{ report: Report | null; busy: boolean; sqlite?: boolean; sshId?: string | null; unsaved?: boolean }>();
/** The page to go to. When something is `unsaved`, it is to be saved first. */
const emit = defineEmits<{ goToSsh: [path: string] }>();
const next = computed(() => sshStep(props.report?.ssh_code, props.sshId));
const nextLabel = computed(() => {
  const label = next.value?.label ?? "";
  return props.unsaved ? `Save and ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label;
});

const LABELS: Record<Stage, string> = {
  find: "Find the server",
  reach: "Reach the port",
  encrypt: "Encryption",
  sign_in: "Sign in",
  database: "Open the database",
};
const steps = computed(() => {
  const stages: Stage[] = props.sqlite ? ["reach"] : ["find", "reach", "encrypt", "sign_in", "database"];
  return stages.map((stage) => {
    const step = props.report?.steps.find((s) => s.stage === stage);
    const label = props.sqlite ? "Open the file" : stage === "find" && props.sshId ? "Go through SSH" : LABELS[stage];
    return { stage, label, step };
  });
});
const failed = computed(() => props.report?.steps.find((s) => !s.ok));

/** A form is often taller than its window, so the result comes into view. */
const root = ref<HTMLElement | null>(null);
async function show(): Promise<void> {
  await nextTick();
  root.value?.scrollIntoView?.({ block: "nearest" });
}
onMounted(show);
watch(() => [props.busy, props.report], show);
</script>

<template>
  <div ref="root" class="scroll-my-4 border" aria-live="polite" data-testid="test-report">
    <p
      :class="
        cn(
          'flex h-9 items-center gap-2 border-b px-3 text-[13px] font-semibold',
          !busy && report?.server && 'bg-live/15',
          !busy && failed && 'bg-destructive/10 text-destructive',
        )
      "
    >
      <template v-if="busy"><Spinner class="size-3.5" /> Connecting</template>
      <template v-else-if="report?.server">
        <span class="size-2 bg-live" aria-hidden="true" /> Connected
        <span class="font-normal text-muted-foreground">
          to {{ ENGINES[report.server.engine].label }} <span class="font-mono text-xs">{{ report.server.version }}</span> in
          {{ seconds(report.took_ms) }}
        </span>
      </template>
      <template v-else><span class="size-2 bg-destructive" aria-hidden="true" /> Not connected</template>
    </p>
    <ol class="px-3 py-2">
      <li v-for="s in steps" :key="s.stage" class="flex min-h-7 items-start gap-2 py-1 text-[13px]">
        <Check v-if="s.step?.ok" class="mt-0.5 size-3.5 shrink-0 text-brand" aria-label="Done" />
        <X v-else-if="s.step" class="mt-0.5 size-3.5 shrink-0 text-destructive" aria-label="Failed" />
        <Minus v-else class="mt-0.5 size-3.5 shrink-0 text-faint/60" aria-label="Not reached" />
        <span :class="cn('w-[132px] shrink-0', !s.step && 'text-faint')">{{ s.label }}</span>
        <span
          v-if="s.step?.detail"
          :class="cn('selectable min-w-0 break-words', s.step.ok ? 'font-mono text-xs leading-5 text-muted-foreground' : 'text-destructive')"
          >{{ s.step.detail }}</span
        >
      </li>
    </ol>
    <p v-if="!busy && report?.advice" class="border-t bg-background px-3 py-2 text-[13px] leading-relaxed">{{ report.advice }}</p>
    <div v-if="!busy && next" class="border-t bg-background px-3 py-2">
      <Button variant="outline" class="h-8" @click="emit('goToSsh', next.path)">{{ nextLabel }}</Button>
    </div>
  </div>
</template>
