<script setup lang="ts">
import { ArrowDownUp, Wand2 } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { detect } from "../lib/detect";
import { decode, encode, FORMS, guessForm, type Form } from "../lib/encode";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import Editor from "../ui/Editor.vue";
import NextSteps from "../ui/NextSteps.vue";
import Output from "../ui/Output.vue";
import Panes from "../ui/Panes.vue";

const text = kept("encode.text", "");
const form = kept<string>("encode.form", "base64");
const way = kept<string>("encode.way", "encode");

const nameOf = (which: string): string => (which === "unicode" ? "Unicode escapes" : (FORMS.find((f) => f.value === which)?.label ?? which));
const result = computed((): { value: string; problem: string | null } => {
  try {
    return { value: (way.value === "encode" ? encode : decode)(form.value as Form, text.value), problem: null };
  } catch (error) {
    return { value: "", problem: errorText(error) };
  }
});

/** What the text is written in already, when that is not what is chosen. Either
 *  alphabet of Base64 reads the other. */
const family = (which: string): string => (which === "base64url" ? "base64" : which);
const offer = computed(() => {
  const guess = guessForm(text.value);
  return guess && (way.value === "encode" || family(guess) !== family(form.value)) ? guess : null;
});

function accept(): void {
  if (!offer.value) return;
  form.value = offer.value;
  way.value = "decode";
}

/** The result becomes what is to be turned back. */
function swap(): void {
  if (!result.value.problem) text.value = result.value.value;
  way.value = way.value === "encode" ? "decode" : "encode";
}

function take(given: string): void {
  text.value = given;
  const guess = guessForm(given);
  if (guess) {
    form.value = guess;
    way.value = "decode";
  } else if (result.value.problem) way.value = "encode";
}

/** What was inside may have a tool of its own. */
const next = computed(() => (way.value === "decode" && result.value.value ? detect(result.value.value).filter((s) => s.tool !== "encode").slice(0, 2) : []));

useTool("encode", {
  take,
  example: () => {
    text.value = "Ciao, Zoë! 50% off & free shipping ☕";
    way.value = "encode";
  },
  clear: () => void (text.value = ""),
  empty: () => !text.value,
});
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-3">
      <SegmentedControl v-model="way" :options="[{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }]" size="md" aria-label="Which way" />
      <SegmentedControl v-model="form" :options="FORMS" size="md" variant="plain" aria-label="Form" />
      <Button variant="ghost" size="sm" :disabled="!text || !!result.problem" title="Puts the result on the left, and goes the other way" @click="swap"><ArrowDownUp /> Swap</Button>
      <Button v-if="offer" variant="outline" size="sm" class="border-brand/60 bg-selected" data-testid="offer-decode" @click="accept"><Wand2 class="text-brand" /> It looks like {{ nameOf(offer) }}: decode it</Button>
    </div>
    <Panes>
      <Editor v-model="text" :label="way === 'encode' ? 'Text' : nameOf(form)" autofocus :placeholder="way === 'encode' ? 'Write or paste a text' : `Paste the ${nameOf(form)} to read`" />
      <Output fill :label="way === 'encode' ? nameOf(form) : 'Text'" :value="result.value" :problem="result.problem" :placeholder="way === 'encode' ? 'The same text encoded appears here as you write.' : 'What it says appears here.'" />
    </Panes>
    <NextSteps :steps="next" />
  </div>
</template>
