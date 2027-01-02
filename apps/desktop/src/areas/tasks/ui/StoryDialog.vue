<script setup lang="ts">
import { Sparkles } from "lucide-vue-next";
import { computed } from "vue";

import { FLOWS } from "@/areas/brief/lib/guide";
import type { Agent } from "@/areas/site/assistant/api";
import Markdown from "@/components/markdown/Markdown.vue";
import Button from "@/components/ui/Button.vue";
import Modal from "@/components/ui/Modal.vue";

import { nextStep, type Story } from "../lib/stories";

/** A story, to read. Its next step is taken by who leads it. */
const props = defineProps<{ story: Story | null; agent: Agent }>();
const emit = defineEmits<{ close: []; step: [prompt: string] }>();
const step = computed(() => (props.story ? nextStep(props.story, props.agent) : null));
</script>

<template>
  <Modal :open="!!story" :title="`${story?.code ?? ''} ${story?.title ?? ''}`" size="lg" @update:open="emit('close')">
    <div v-if="story" data-testid="story-dialog">
      <p class="mb-4 text-[13px] text-muted-foreground">{{ story.said }}{{ story.priority ? `, ${story.priority}` : "" }}. {{ FLOWS[story.flow].name }} keeps this story: it changes with its own steps, not by hand.</p>
      <Markdown :text="story.text || '*Nothing more is written.*'" />
    </div>
    <template #footer><Button v-if="step" size="sm" data-testid="story-step" @click="emit('step', step.prompt)"><Sparkles />{{ step.name }}</Button><Button v-else size="sm" variant="outline" @click="emit('close')">Close</Button></template>
  </Modal>
</template>
