<script setup lang="ts">
import { Check, CircleAlert, Minus, X } from "lucide-vue-next";
import { computed, watch } from "vue";

import Spinner from "@/components/ui/Spinner.vue";
import { cn } from "@/lib/utils";

import type { Attempt } from "../attempt";
import HostKeyCard from "./HostKeyCard.vue";
import QuestionCard from "./QuestionCard.vue";

/**
 * The way to a server, step by step: what is done, what is going on, what the
 * user has to say, and where it stopped. Used while a tab connects, to test a
 * connection and to install a key.
 */
const props = defineProps<{ attempt: Attempt }>();
const emit = defineEmits<{ answer: [string[] | null]; trust: [] }>();

const dismissed = defineModel<boolean>("dismissed", { default: false });
watch(
  () => props.attempt.hostKey,
  () => (dismissed.value = false),
);
const several = computed(() => props.attempt.hops.length > 1);
const asksAboutKey = computed(() => props.attempt.hostKey !== null && !dismissed.value);
</script>

<template>
  <div class="space-y-4" data-testid="ssh-progress">
    <ol class="space-y-3" aria-live="polite">
      <li v-if="attempt.hops.length === 0 && attempt.state === 'running'" class="flex items-center gap-2.5 text-[13px]">
        <Spinner class="!size-3.5" /> Looking up the server
      </li>
      <li v-for="(hop, i) in attempt.hops" :key="i">
        <p v-if="several" class="mb-1.5 flex items-baseline gap-2 text-xs text-muted-foreground">
          <span class="font-mono text-foreground">{{ hop.host }}{{ hop.port === 22 ? "" : `:${hop.port}` }}</span>
          <span v-if="i < attempt.hops.length - 1">on the way</span>
        </p>
        <ul :class="cn('space-y-1.5', several && 'border-l pl-3')">
          <li
            v-for="step in hop.steps"
            :key="step.label"
            :class="cn('flex items-center gap-2.5 text-[13px]', step.state === 'waiting' && 'text-faint')"
            :data-state="step.state"
          >
            <span class="grid size-4 shrink-0 place-items-center" aria-hidden="true">
              <Check v-if="step.state === 'done'" class="size-3.5 text-success" />
              <X v-else-if="step.state === 'failed'" class="size-3.5 text-destructive" />
              <CircleAlert
                v-else-if="step.state === 'active' && (attempt.question || attempt.hostKey)"
                class="size-3.5 text-warning"
              />
              <Spinner v-else-if="step.state === 'active'" class="!size-3.5" />
              <Minus v-else class="size-3.5 opacity-50" />
            </span>
            <span :class="step.state === 'failed' ? 'font-medium text-destructive' : ''">{{ step.label }}</span>
            <span v-if="step.detail" class="truncate text-xs text-muted-foreground">{{ step.detail }}</span>
          </li>
        </ul>
      </li>
    </ol>

    <pre
      v-if="attempt.banner && !asksAboutKey"
      class="terminal selectable max-h-40 overflow-auto whitespace-pre-wrap px-3.5 py-2.5"
      aria-label="Message from the server"
      >{{ attempt.banner.trim() }}</pre
    >

    <QuestionCard v-if="attempt.question" :question="attempt.question" @answer="emit('answer', $event)" />
    <HostKeyCard
      v-else-if="attempt.hostKey && asksAboutKey"
      :ask="attempt.hostKey"
      :busy="attempt.state === 'running'"
      @trust="emit('trust')"
      @cancel="dismissed = true"
    />
    <div
      v-else-if="attempt.state === 'failed' && attempt.problem && attempt.problem.code !== 'cancelled'"
      class="border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-[13px] leading-relaxed text-destructive"
      role="alert"
      data-testid="ssh-problem"
    >
      {{ attempt.problem.message }}
    </div>
  </div>
</template>
