<script setup lang="ts">
import { computed } from "vue";

import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Button from "@/components/ui/Button.vue";

import { kept } from "../lib/kept";
import { CASES, countText, LINES } from "../lib/text";
import { bytes, counted } from "../lib/words";

const text = kept("text.text", "");
const count = computed(() => countText(text.value));
const told = computed(() => [counted(count.value.characters, "character"), counted(count.value.words, "word"), counted(count.value.lines, "line"), bytes(count.value.bytes)].join(", "));
</script>

<template>
  <div class="space-y-5">
    <Field label="Text">
      <template #aside><span class="text-muted-foreground" data-testid="count">{{ told }}</span></template>
      <template #default="{ id }"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="8" autofocus /></template>
    </Field>
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[13px] text-muted-foreground">Lines</span>
      <Button v-for="l in LINES" :key="l.id" variant="outline" size="sm" :disabled="!text" @click="text = l.make(text)">{{ l.label }}</Button>
    </div>
    <Section v-if="text.trim() && count.lines === 1" title="Written as">
      <Details><DetailRow v-for="c in CASES" :key="c.id" :label="c.label" :value="c.make(text)" copy /></Details>
    </Section>
    <p v-else class="text-[13px] text-muted-foreground">Write one line to see it as camelCase, snake_case, a slug and the rest.</p>
  </div>
</template>
