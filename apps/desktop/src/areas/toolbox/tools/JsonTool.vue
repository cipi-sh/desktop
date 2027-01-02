<script setup lang="ts">
import { computed } from "vue";

import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { read, toJson, toPhp } from "../lib/data";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import Editor from "../ui/Editor.vue";
import Output from "../ui/Output.vue";
import Panes from "../ui/Panes.vue";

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
const FROM = { json: "JSON", php: "a PHP array" } as const;

/** What comes from PHP is brought here to become JSON. */
function take(given: string): void {
  text.value = given;
  if (result.value.from === "php") to.value = "json";
}

useTool("json", {
  take,
  example: () => void (text.value = '{"order":1042,"customer":{"name":"Ada Lovelace","email":"ada@example.com"},"items":[{"sku":"BOOT-42","qty":1,"price":189.00},{"sku":"SOCK-M","qty":3,"price":9.50}],"paid":true,"coupon":null}'),
  clear: () => void (text.value = ""),
  empty: () => !text.value,
});
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-3">
      <span class="text-[13px] text-muted-foreground">Turn it into</span>
      <SegmentedControl v-model="to" :options="[{ value: 'json', label: 'Tidy JSON' }, { value: 'short', label: 'JSON on one line' }, { value: 'php', label: 'PHP array' }]" size="md" aria-label="Turn it into" />
      <span v-if="result.from" class="text-xs text-muted-foreground" data-testid="read-as">Read as {{ FROM[result.from] }}</span>
    </div>
    <Panes>
      <Editor v-model="text" label="JSON, or a PHP array" autofocus :invalid="!!result.problem" :placeholder="'Paste one or the other:\n\n{&quot;name&quot;: &quot;Shop&quot;}\n\n[\'name\' => \'Shop\']'" />
      <Output fill :label="to === 'php' ? 'PHP array' : 'JSON'" :value="result.value" :problem="result.problem" :wrap="to === 'short'" placeholder="It appears here in order, or with the line where it breaks." />
    </Panes>
  </div>
</template>
