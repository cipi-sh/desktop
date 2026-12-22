<script setup lang="ts">
import { X } from "lucide-vue-next";
import { useId, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { vaultCheckTotp, type CodeKey } from "../api";
import { labelIn } from "../codes";
import SecretInput from "./SecretInput.vue";
import { spaced, useCode } from "./useCode";

/** The key of one second factor, and the code it gives as proof that it works. */
const props = defineProps<{
  modelValue: CodeKey;
  /** Its place among the codes, from 0. */
  at: number;
  /** Whether there are others to tell it from. */
  several: boolean;
  id?: string;
}>();
const emit = defineEmits<{ "update:modelValue": [CodeKey]; remove: []; checked: [string, boolean] }>();

const own = useId();
const { code, left, problem } = useCode(
  () => props.modelValue.secret.trim(),
  () => (props.modelValue.secret.trim() ? vaultCheckTotp(props.modelValue.secret.trim()) : null),
);
watch([code, problem], () => emit("checked", props.modelValue.secret.trim(), !problem.value));

/** A link names the code, until the user does. */
function type(secret: string): void {
  const { label, secret: before } = props.modelValue;
  const chosen = label !== "" && label !== labelIn(before);
  emit("update:modelValue", { label: chosen || !props.several ? label : labelIn(secret), secret });
}
</script>

<template>
  <div data-testid="code-key">
    <div class="flex items-center gap-2">
      <Input
        v-if="several"
        class="w-[36%] shrink-0"
        :model-value="modelValue.label"
        placeholder="Name"
        :aria-label="`Name of code ${at + 1}`"
        @update:model-value="emit('update:modelValue', { ...modelValue, label: String($event) })"
      />
      <SecretInput
        :id="id ?? own"
        class="min-w-0 flex-1"
        :model-value="modelValue.secret"
        :label="several ? `setup key ${at + 1}` : 'setup key'"
        :placeholder="several ? 'Setup key or otpauth:// link' : 'None'"
        :invalid="!!problem"
        @update:model-value="type"
      />
      <Button
        v-if="several"
        variant="ghost"
        size="icon"
        class="size-8 text-muted-foreground"
        :aria-label="`Remove code ${at + 1}`"
        @click="emit('remove')"
        ><X
      /></Button>
    </div>
    <p v-if="problem" role="alert" class="mt-1.5 text-[13px] text-destructive">{{ problem }}</p>
    <p v-else-if="code" class="mt-1.5 text-xs text-muted-foreground" data-testid="totp-preview">
      The code now is
      <span class="font-mono text-[13px] font-medium tabular-nums text-foreground">{{ spaced(code.code) }}</span>
      ({{ left }}s).<template v-if="!several"> The site asks for it to finish.</template>
    </p>
  </div>
</template>
