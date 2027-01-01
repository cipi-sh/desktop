<script setup lang="ts">
import { computed, reactive, ref } from "vue";

import Markdown from "@/components/markdown/Markdown.vue";
import Button from "@/components/ui/Button.vue";

import DiffView from "../code/DiffView.vue";
import { rulesIn } from "./claude";
import type { Ask } from "./items";

/** What the assistant waits for: a yes, or an answer. */
const props = defineProps<{ ask: Ask }>();
const emit = defineEmits<{ answer: [yes: boolean, more: { always?: boolean; answers?: Record<string, string>; why?: string }] }>();

const why = ref("");
const refusing = ref(false);
const rules = computed(() => rulesIn(props.ask.rules));
const canAlways = computed(() => props.ask.rules.length > 0);
const title = computed(() => {
  if (props.ask.questions) return "It has a question";
  if (props.ask.plan !== null) return "The plan is ready";
  return { run: "May it run this?", edit: "May it make this change?", write: "May it write this file?", web: "May it go on the web?", read: "May it read this?" }[props.ask.item.tool as string] ?? "May it do this?";
});

const chosen = reactive<Record<string, string[]>>({});
const own = reactive<Record<string, string>>({});
function choose(question: string, label: string, several: boolean): void {
  const now = chosen[question] ?? [];
  if (several) chosen[question] = now.includes(label) ? now.filter((l) => l !== label) : [...now, label];
  else {
    chosen[question] = [label];
    own[question] = "";
  }
}
const answers = computed(() =>
  Object.fromEntries((props.ask.questions ?? []).map((q) => [q.question, [...(chosen[q.question] ?? []), own[q.question]?.trim()].filter(Boolean).join(", ")])),
);
const answered = computed(() => Object.values(answers.value).every(Boolean));
</script>

<template>
  <section class="border border-warning/60 bg-card" aria-live="assertive" data-testid="ask-card">
    <h3 class="flex items-center gap-2 border-b bg-warning/10 px-3 py-2 text-[13px] font-semibold"><span class="size-2 bg-warning" aria-hidden="true" />{{ title }}</h3>
    <template v-if="ask.questions">
      <div class="space-y-4 px-3 py-3">
        <fieldset v-for="q in ask.questions" :key="q.question">
          <legend class="mb-2 text-[13.5px] font-medium">{{ q.question }}</legend>
          <label v-for="o in q.options" :key="o.label" class="mb-1 flex cursor-pointer items-start gap-2.5 border px-2.5 py-2 text-[13px] hover:bg-accent/50 has-[:checked]:border-brand has-[:checked]:bg-selected">
            <input :type="q.multiSelect ? 'checkbox' : 'radio'" :name="q.question" :checked="chosen[q.question]?.includes(o.label)" class="mt-0.5 accent-[hsl(var(--brand))]" @change="choose(q.question, o.label, q.multiSelect)" />
            <span><span class="font-medium">{{ o.label }}</span><span v-if="o.description" class="block text-xs text-muted-foreground">{{ o.description }}</span></span>
          </label>
          <input v-model="own[q.question]" class="h-8 w-full border border-input bg-card px-2.5 text-[13px] outline-none focus:border-brand" placeholder="Or write your answer" :aria-label="`Your answer to: ${q.question}`" @input="!q.multiSelect && (chosen[q.question] = [])" />
        </fieldset>
      </div>
      <div class="flex gap-2 border-t px-3 py-2.5">
        <Button size="sm" :disabled="!answered" @click="emit('answer', true, { answers })">Answer</Button>
        <Button size="sm" variant="ghost" @click="emit('answer', false, { why: 'The user did not want to answer. Go on with what seems best.' })">Skip</Button>
      </div>
    </template>
    <template v-else>
      <div v-if="ask.plan !== null" class="scrollbar-slim max-h-80 overflow-y-auto px-3 py-3"><Markdown :text="ask.plan" /></div>
      <template v-else>
        <p v-if="ask.item.detail" class="px-3 pt-2.5 text-[13px] text-muted-foreground">{{ ask.item.detail }}</p>
        <pre v-if="ask.item.tool === 'run'" class="mx-3 my-2.5 select-text whitespace-pre-wrap break-words bg-muted px-3 py-2 font-mono text-[12px]">{{ ask.item.title }}</pre>
        <p v-else class="select-text break-words px-3 py-2.5 font-mono text-[12px]">{{ ask.item.title }}</p>
        <DiffView v-if="ask.item.change" small class="border-t" :path="ask.item.path ?? ''" :before="ask.item.change.before" :after="ask.item.change.after" />
        <p v-if="ask.reason" class="px-3 pb-2.5 text-xs text-muted-foreground">{{ ask.reason }}</p>
      </template>
      <form v-if="refusing" class="flex gap-2 border-t px-3 py-2.5" @submit.prevent="emit('answer', false, { why })">
        <input v-model="why" class="h-8 min-w-0 flex-1 border border-input bg-card px-2.5 text-[13px] outline-none focus:border-brand" placeholder="What should it do instead?" aria-label="What should it do instead?" autofocus />
        <Button size="sm" type="submit">Send</Button>
      </form>
      <div v-else class="flex flex-wrap gap-2 border-t px-3 py-2.5">
        <Button size="sm" data-testid="allow" @click="emit('answer', true, {})">{{ ask.plan !== null ? "Go ahead" : "Allow" }}</Button>
        <Button v-if="canAlways && ask.plan === null" size="sm" variant="outline" :title="rules.length ? `Does not ask again in this site for: ${rules.join(', ')}` : 'Does not ask again in this conversation'" @click="emit('answer', true, { always: true })">Always allow</Button>
        <Button size="sm" variant="ghost" @click="refusing = true">{{ ask.plan !== null ? "Change it" : "No" }}</Button>
      </div>
    </template>
  </section>
</template>
