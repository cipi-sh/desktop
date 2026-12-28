<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { computed } from "vue";

import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { readAddress, withQuery } from "../lib/address";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";

const text = kept("address.text", "");
const result = computed(() => {
  if (!text.value.trim()) return { parts: null, problem: null };
  try {
    return { parts: readAddress(text.value), problem: null };
  } catch (error) {
    return { parts: null, problem: errorText(error) };
  }
});

function change(at: number, more: { name?: string; value?: string } | null): void {
  const query = [...(result.value.parts?.query ?? [])];
  if (more === null) query.splice(at, 1);
  else query[at] = { ...(query[at] ?? { name: "", value: "" }), ...more };
  text.value = withQuery(text.value, query);
}
const add = (): void => change(result.value.parts?.query.length ?? 0, { name: "name", value: "" });
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="Address" :error="result.problem"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="3" autofocus placeholder="https://example.com/search?q=shoes&page=2" /></Field>
    <template v-if="result.parts">
      <Section title="Parts"><Details><DetailRow v-for="row in result.parts.rows" :key="row.label" :label="row.label" :value="row.value" copy /></Details></Section>
      <Section title="Parameters" :count="result.parts.query.length">
        <template #actions><Button variant="outline" size="sm" @click="add"><Plus /> Add</Button></template>
        <p v-if="!result.parts.query.length" class="text-[13px] text-muted-foreground">There are none.</p>
        <div v-for="(p, i) in result.parts.query" :key="i" class="mb-2 flex gap-2 last:mb-0">
          <Input :model-value="p.name" :aria-label="`Name ${i + 1}`" class="w-56 font-mono text-[13px]" @change="change(i, { name: ($event.target as HTMLInputElement).value })" />
          <Input :model-value="p.value" :aria-label="`Value ${i + 1}`" class="flex-1 font-mono text-[13px]" @change="change(i, { value: ($event.target as HTMLInputElement).value })" />
          <Button variant="ghost" size="icon" :aria-label="`Remove ${p.name}`" @click="change(i, null)"><X /></Button>
        </div>
      </Section>
    </template>
  </div>
</template>
