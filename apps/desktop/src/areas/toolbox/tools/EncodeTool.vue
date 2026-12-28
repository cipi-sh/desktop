<script setup lang="ts">
import { ArrowDownUp } from "lucide-vue-next";
import { computed } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { decode, encode, FORMS, type Form } from "../lib/encode";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const text = kept("encode.text", "");
const form = kept<string>("encode.form", "base64");
const way = kept<string>("encode.way", "encode");

const result = computed(() => {
  try {
    return { value: (way.value === "encode" ? encode : decode)(form.value as Form, text.value), problem: null };
  } catch (error) {
    return { value: "", problem: errorText(error) };
  }
});

/** The result becomes what is to be turned back. */
function turn(): void {
  if (!result.value.problem) text.value = result.value.value;
  way.value = way.value === "encode" ? "decode" : "encode";
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center gap-3">
      <SegmentedControl v-model="way" :options="[{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }]" aria-label="Which way" />
      <SegmentedControl v-model="form" :options="FORMS" variant="plain" aria-label="Form" />
      <Button variant="ghost" size="sm" @click="turn"><ArrowDownUp /> Turn round</Button>
    </div>
    <Field v-slot="{ id }" label="Text"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="6" autofocus /></Field>
    <Output :value="result.value" :problem="result.problem" />
  </div>
</template>
