<script setup lang="ts">
import { computed, ref } from "vue";

import type { LanguageName } from "@/areas/site/code/languages";
import CopyButton from "@/areas/toolbox/ui/CopyButton.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import type { Request } from "../lib/model";
import { LANGUAGES, snippet, type SnippetId } from "../lib/snippets";
import { built } from "../store";
import CodeField from "./CodeField.vue";

/** The request as code, with its values in. */
const props = defineProps<{ request: Request }>();
const emit = defineEmits<{ close: [] }>();
const LAST = "cipi.api.code";
const language = ref<SnippetId>((localStorage.getItem(LAST) as SnippetId | null) ?? "laravel");
const code = computed(() => snippet(language.value, built(props.request).ask));
function choose(id: string): void {
  language.value = id as SnippetId;
  localStorage.setItem(LAST, id);
}
const colours = computed(() => (LANGUAGES.find((l) => l.id === language.value)?.language.replace("Python", "Text") ?? "Text") as LanguageName);
</script>

<template>
  <DialogFrame open title="As code" width="xl" @update:open="emit('close')">
    <SegmentedControl :model-value="language" :options="LANGUAGES.map((l) => ({ value: l.id, label: l.label }))" aria-label="Language" class="mb-3" @update:model-value="choose" />
    <CodeField :key="language" class="h-72 border" :model-value="code" :language="colours" label="The request as code" readonly />
    <p class="mt-3 text-[13px] text-muted-foreground">The values of the variables are in it, secrets too: look at it before you share it.</p>
    <template #footer><CopyButton :value="code" big /><Button @click="emit('close')">Done</Button></template>
  </DialogFrame>
</template>
