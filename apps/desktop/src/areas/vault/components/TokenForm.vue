<script setup lang="ts">
import { computed, useId } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import type { TokenData } from "../api";
import { expiry } from "../lists";
import EditorField from "./EditorField.vue";
import SecretInput from "./SecretInput.vue";

/** The fields of an API token. */
const props = defineProps<{ modelValue: TokenData; problems: Record<string, string> }>();
const emit = defineEmits<{ "update:modelValue": [TokenData]; blur: [string] }>();

const id = useId();
const set = (part: Partial<TokenData>): void => emit("update:modelValue", { ...props.modelValue, ...part });

const TERMS = [
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "1 year", days: 365 },
];

function inDays(days: number): string {
  const day = new Date();
  day.setDate(day.getDate() + days);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

const said = computed(() => (props.modelValue.expires_on ? expiry(props.modelValue.expires_on).text : "Never expires"));
</script>

<template>
  <EditorField label="Token" :for="`${id}-secret`" :error="problems.secret">
    <SecretInput
      :id="`${id}-secret`"
      :model-value="modelValue.secret"
      label="token"
      :invalid="!!problems.secret"
      @update:model-value="set({ secret: $event })"
      @blur="emit('blur', 'secret')"
    />
  </EditorField>
  <EditorField label="Website" :for="`${id}-url`" hint="Where it is made and renewed.">
    <Input
      :id="`${id}-url`"
      :model-value="modelValue.url"
      class="font-mono text-[13px]"
      placeholder="https://example.com/settings/tokens"
      @update:model-value="set({ url: $event })"
    />
  </EditorField>
  <EditorField label="Expires" :for="`${id}-expires`" :hint="said">
    <div class="flex flex-wrap items-center gap-1.5">
      <Input
        :id="`${id}-expires`"
        type="date"
        class="w-40 font-mono text-[13px]"
        :model-value="modelValue.expires_on"
        @update:model-value="set({ expires_on: $event })"
      />
      <Button
        v-for="term in TERMS"
        :key="term.days"
        variant="outline"
        size="sm"
        class="h-9 text-muted-foreground"
        @click="set({ expires_on: inDays(term.days) })"
        >{{ term.label }}</Button
      >
      <Button
        v-if="modelValue.expires_on"
        variant="ghost"
        size="sm"
        class="h-9 text-muted-foreground"
        @click="set({ expires_on: '' })"
        >Never</Button
      >
    </div>
  </EditorField>
</template>
