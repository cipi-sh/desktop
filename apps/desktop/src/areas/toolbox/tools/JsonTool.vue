<script setup lang="ts">
import { computed } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { read, toJson, toPhp } from "../lib/data";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const text = kept("json.text", "");
const to = kept<string>("json.to", "json");

const result = computed(() => {
  if (!text.value.trim()) return { value: "", problem: null, from: null };
  try {
    const { data, from } = read(text.value);
    return { value: to.value === "php" ? toPhp(data) : toJson(data, to.value === "short" ? 0 : 4), problem: null, from };
  } catch (error) {
    return { value: "", problem: errorText(error), from: null };
  }
});
</script>

<template>
  <div class="space-y-5">
    <SegmentedControl v-model="to" :options="[{ value: 'json', label: 'JSON' }, { value: 'short', label: 'JSON on one line' }, { value: 'php', label: 'PHP array' }]" aria-label="Turn it into" />
    <div class="grid gap-5 lg:grid-cols-2">
      <Field v-slot="{ id }" label="JSON, or a PHP array" class="min-w-0"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="22" autofocus :placeholder="'{&quot;name&quot;: &quot;Shop&quot;}'" /></Field>
      <Output class="min-w-0" :label="result.from === 'php' ? 'Read as PHP' : 'Result'" :value="result.value" :problem="result.problem" :wrap="to === 'short'" tall />
    </div>
  </div>
</template>
