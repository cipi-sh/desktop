<script setup lang="ts">
import { computed, ref } from "vue";

import Markdown from "@/components/markdown/Markdown.vue";
import { SECTION_LABEL } from "@/components/ui/styles";

import { fieldsOf, type FieldRow } from "../lib/spec/schema";
import type { Operation, Spec } from "../lib/spec/read";
import Fields from "./Fields.vue";

/** What the description of the API says about one request. */
const props = defineProps<{ spec: Spec; operation: Operation }>();

const params = computed<FieldRow[]>(() => props.operation.params.map((p) => ({ name: p.name, path: `${p.in}/${p.name}`, depth: 0, type: `${p.schema.type ?? "string"}, ${{ path: "in the path", query: "in the address", header: "header" }[p.in]}`, required: p.required, note: p.note, values: (p.schema.enum ?? []).map(String), deprecated: false })));
const body = computed(() => fieldsOf(props.spec.root, props.operation.body?.schema ?? undefined));
const at = ref(props.operation.answers[0]?.status ?? "");
const answer = computed(() => props.operation.answers.find((a) => a.status === at.value) ?? null);
const fields = computed(() => fieldsOf(props.spec.root, answer.value?.schema ?? undefined));
const tone = (status: string): string => (/^[45]/.test(status) ? "text-destructive" : /^3/.test(status) ? "text-warning" : "text-success");
</script>

<template>
  <div class="flex flex-col gap-5">
    <p v-if="operation.deprecated" class="text-[13px] text-warning">Deprecated: it may be taken away.</p>
    <Markdown v-if="operation.note" :text="operation.note" />
    <section v-if="params.length"><h4 class="mb-1.5" :class="SECTION_LABEL">Parameters</h4><Fields :rows="params" /></section>
    <section v-if="operation.body"><h4 class="mb-1.5" :class="SECTION_LABEL">Body, {{ operation.body.mime }}</h4><Fields v-if="body.length" :rows="body" /><p v-else class="text-[13px] text-muted-foreground">Its fields are not described.</p></section>
    <section v-if="operation.answers.length">
      <h4 class="mb-1.5" :class="SECTION_LABEL">Answers</h4>
      <div class="mb-2 flex flex-wrap gap-1"><button v-for="a in operation.answers" :key="a.status" type="button" class="border px-2 py-0.5 font-mono text-[12px] font-semibold" :class="[tone(a.status), a.status === at ? 'bg-selected' : 'hover:bg-secondary']" :aria-pressed="a.status === at" @click="at = a.status">{{ a.status }}</button></div>
      <p v-if="answer?.note" class="mb-2 text-[13px] text-muted-foreground">{{ answer.note }}</p>
      <Fields v-if="fields.length" :rows="fields" />
    </section>
  </div>
</template>
