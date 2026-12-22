<script setup lang="ts">
import { KeyRound } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import type { Question } from "../api";

/** What a server, or a locked key, wants to know to go on. */
const props = defineProps<{ question: Question }>();
const emit = defineEmits<{ answer: [string[] | null] }>();

const answers = ref<string[]>([]);
const form = ref<HTMLFormElement | null>(null);

async function begin(): Promise<void> {
  answers.value = props.question.prompts.map(() => "");
  await nextTick();
  form.value?.querySelector("input")?.focus();
}
watch(() => props.question, begin);
onMounted(begin);

const title = computed(() => props.question.title || `${props.question.host} asks`);
/** `Password:` reads as a label once its colon is gone. */
const label = (text: string): string => text.trim().replace(/:$/, "") || "Answer";

function submit(): void {
  const given = answers.value;
  answers.value = [];
  emit("answer", given);
}
</script>

<template>
  <form ref="form" class="border bg-card p-5" data-testid="ssh-question" @submit.prevent="submit">
    <div class="flex items-start gap-3">
      <KeyRound class="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <h3 class="text-[15px] font-semibold">{{ title }}</h3>
        <p v-if="question.instructions" class="mt-1 whitespace-pre-line text-[13px] text-muted-foreground">
          {{ question.instructions }}
        </p>
      </div>
    </div>
    <label v-for="(prompt, i) in question.prompts" :key="i" class="mt-4 block text-[13px] font-medium">
      {{ label(prompt.label) }}
      <Input
        :model-value="answers[i] ?? ''"
        :type="prompt.hidden ? 'password' : 'text'"
        class="mt-1.5 font-mono"
        autocomplete="off"
        @update:model-value="answers[i] = $event"
      />
    </label>
    <div class="mt-5 flex items-center gap-2">
      <Button type="submit">Continue</Button>
      <Button variant="ghost" @click="emit('answer', null)">Cancel</Button>
    </div>
  </form>
</template>
