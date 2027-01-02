<script setup lang="ts">
import { AlignLeft, File as FileIcon } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { pickOpenFile } from "@/ipc/client";

import { pretty } from "../lib/bring";
import type { Body, BodyType } from "../lib/model";
import type { Scope } from "../lib/variables";
import CodeField from "./CodeField.vue";
import KeyValues from "./KeyValues.vue";

/** What a request carries. */
const props = defineProps<{ modelValue: Body; scope: Scope; method: string }>();
const emit = defineEmits<{ "update:modelValue": [Body]; send: [] }>();

const TYPES: { value: BodyType; label: string }[] = [
  { value: "none", label: "None" }, { value: "json", label: "JSON" }, { value: "form", label: "Form" }, { value: "multipart", label: "Form with files" }, { value: "graphql", label: "GraphQL" }, { value: "xml", label: "XML" },
  { value: "text", label: "Text" }, { value: "file", label: "File" },
];
const put = (patch: Partial<Body>): void => emit("update:modelValue", { ...props.modelValue, ...patch });
const written = computed(() => ["json", "xml", "text"].includes(props.modelValue.type));
const silent = computed(() => ["GET", "HEAD"].includes(props.method) && !["none", "json"].includes(props.modelValue.type));
async function choose(): Promise<void> {
  const file = await pickOpenFile();
  if (file) put({ file });
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-3">
    <div class="flex items-center gap-2">
      <SegmentedControl :model-value="modelValue.type" :options="TYPES" aria-label="Kind of body" data-testid="body-type" @update:model-value="(type) => put({ type: type as BodyType })" />
      <span class="flex-1" />
      <Button v-if="modelValue.type === 'json' && modelValue.text" variant="ghost" size="sm" @click="put({ text: pretty(modelValue.text) })"><AlignLeft />Tidy</Button>
    </div>
    <p v-if="silent" class="text-[13px] text-warning">{{ method }} sends no body of this kind. Choose another method to send it.</p>
    <CodeField v-if="written" :key="modelValue.type" class="min-h-[120px] flex-1 border" :model-value="modelValue.text" :language="modelValue.type === 'json' ? 'JSON' : modelValue.type === 'xml' ? 'XML' : 'Text'" label="Body" :placeholder="modelValue.type === 'json' ? '{ &quot;name&quot;: &quot;{{name}}&quot; }' : ''" @update:model-value="(text) => put({ text })" @send="emit('send')" />
    <template v-else-if="modelValue.type === 'graphql'">
      <CodeField class="min-h-[120px] flex-[2] border" :model-value="modelValue.text" language="JavaScript" label="Query" placeholder="query { … }" @update:model-value="(text) => put({ text })" @send="emit('send')" />
      <CodeField class="min-h-[70px] flex-1 border" :model-value="modelValue.variables" language="JSON" label="Variables of the query" placeholder="{ } the variables of the query" @update:model-value="(variables) => put({ variables })" @send="emit('send')" />
    </template>
    <KeyValues v-else-if="modelValue.type === 'form' || modelValue.type === 'multipart'" :model-value="modelValue.fields" :scope="scope" what="field" :files="modelValue.type === 'multipart'" @update:model-value="(fields) => put({ fields })" @enter="emit('send')" />
    <button v-else-if="modelValue.type === 'file'" type="button" class="flex items-center gap-3 border border-dashed px-4 py-5 text-left text-[13px] hover:bg-accent/60" @click="choose"><FileIcon class="size-5 text-faint" /><span class="truncate font-mono text-[12.5px]">{{ modelValue.file || "Choose the file to send" }}</span></button>
    <p v-else class="text-[13px] text-muted-foreground">This request carries nothing.</p>
  </div>
</template>
