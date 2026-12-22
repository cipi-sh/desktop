<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { computed, onUnmounted, ref, useId, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Switch from "@/components/ui/Switch.vue";

import { vaultCheckTotp, vaultStrength, type CustomField, type LoginData, type Strength } from "../api";
import { usernamesOf } from "../lists";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import SecretInput from "./SecretInput.vue";
import StrengthMark from "./StrengthMark.vue";
import SuggestInput from "./SuggestInput.vue";
import { spaced, useCode } from "./useCode";

/** The fields of a password. */
const props = defineProps<{
  modelValue: LoginData;
  /** The item's name: a password built from it is weaker than it looks. */
  name: string;
  problems: Record<string, string>;
}>();
const emit = defineEmits<{ "update:modelValue": [LoginData]; blur: [string]; code: [boolean] }>();

const id = useId();
const { items } = useVault();
const usernames = computed(() => usernamesOf(items.value));

function set(part: Partial<LoginData>): void {
  emit("update:modelValue", { ...props.modelValue, ...part });
}

const strength = ref<Strength | null>(null);
let turn = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => [props.modelValue.password, props.modelValue.username, props.name],
  () => {
    const mine = ++turn;
    clearTimeout(timer);
    if (!props.modelValue.password) {
      strength.value = null;
      return;
    }
    timer = setTimeout(async () => {
      const { password, username, urls } = props.modelValue;
      const next = await vaultStrength(password, [props.name, username, ...urls]).catch(() => null);
      if (mine === turn) strength.value = next;
    }, 150);
  },
  { immediate: true },
);
onUnmounted(() => {
  turn += 1;
  clearTimeout(timer);
});

const { code, left, problem } = useCode(
  () => props.modelValue.totp.trim(),
  () => (props.modelValue.totp.trim() ? vaultCheckTotp(props.modelValue.totp.trim()) : null),
);
watch(problem, (said) => emit("code", !said));

const urls = computed(() => (props.modelValue.urls.length ? props.modelValue.urls : [""]));
const setUrl = (at: number, url: string): void => set({ urls: urls.value.map((u, n) => (n === at ? url : u)) });

const setField = (at: number, part: Partial<CustomField>): void =>
  set({ fields: props.modelValue.fields.map((f, n) => (n === at ? { ...f, ...part } : f)) });
</script>

<template>
  <EditorField label="Username" :for="`${id}-username`">
    <SuggestInput
      :id="`${id}-username`"
      :model-value="modelValue.username"
      :options="usernames"
      mono
      placeholder="name@example.com"
      @update:model-value="set({ username: $event })"
    />
  </EditorField>

  <EditorField label="Password" :for="`${id}-password`">
    <template #aside><StrengthMark v-if="strength" :strength="strength" /></template>
    <SecretInput
      :id="`${id}-password`"
      :model-value="modelValue.password"
      label="password"
      generate
      @update:model-value="set({ password: $event })"
    />
  </EditorField>

  <EditorField
    label="One-time code"
    :for="`${id}-totp`"
    :error="problem"
    :hint="code ? undefined : 'Paste the setup key, or the otpauth:// link behind the QR code.'"
  >
    <SecretInput
      :id="`${id}-totp`"
      :model-value="modelValue.totp"
      label="setup key"
      placeholder="None"
      :invalid="!!problem"
      @update:model-value="set({ totp: $event })"
    />
    <p v-if="code" class="mt-1.5 text-xs text-muted-foreground" data-testid="totp-preview">
      The code now is
      <span class="font-mono text-[13px] font-medium tabular-nums text-foreground">{{ spaced(code.code) }}</span>
      ({{ left }}s). The site asks for it to finish.
    </p>
  </EditorField>

  <EditorField label="Website" :for="`${id}-url-0`">
    <div class="space-y-2">
      <div v-for="(url, n) in urls" :key="n" class="flex gap-1">
        <Input
          :id="`${id}-url-${n}`"
          :model-value="url"
          class="font-mono text-[13px]"
          placeholder="https://example.com"
          :aria-label="n ? `Website ${n + 1}` : undefined"
          @update:model-value="setUrl(n, $event)"
        />
        <Button
          v-if="urls.length > 1"
          variant="ghost"
          size="icon"
          class="text-muted-foreground"
          :aria-label="`Remove website ${n + 1}`"
          @click="set({ urls: urls.filter((_, at) => at !== n) })"
          ><X
        /></Button>
      </div>
    </div>
    <Button
      v-if="urls[urls.length - 1]"
      variant="ghost"
      size="sm"
      class="-ml-3 mt-1 text-muted-foreground"
      @click="set({ urls: [...urls, ''] })"
      ><Plus /> Add another website</Button
    >
  </EditorField>

  <section v-if="modelValue.fields.length" class="space-y-2" aria-label="More fields">
    <p class="text-[13px] font-medium">More fields</p>
    <div v-for="(field, n) in modelValue.fields" :key="n">
      <div class="flex items-center gap-2">
        <Input
          class="w-[36%] shrink-0"
          :model-value="field.label"
          placeholder="Label"
          :aria-label="`Label of field ${n + 1}`"
          :aria-invalid="problems[`field-${n}`] ? true : undefined"
          @update:model-value="setField(n, { label: $event })"
          @blur="emit('blur', `field-${n}`)"
        />
        <SecretInput
          v-if="field.hidden"
          class="min-w-0 flex-1"
          :model-value="field.value"
          :label="field.label || 'value'"
          placeholder="Value"
          @update:model-value="setField(n, { value: $event })"
        />
        <Input
          v-else
          class="min-w-0 flex-1 font-mono text-[13px]"
          :model-value="field.value"
          placeholder="Value"
          :aria-label="`Value of field ${n + 1}`"
          @update:model-value="setField(n, { value: $event })"
        />
        <label class="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          Hidden
          <Switch :model-value="field.hidden" :aria-label="`Hide field ${n + 1}`" @update:model-value="setField(n, { hidden: $event })" />
        </label>
        <Button
          variant="ghost"
          size="icon"
          class="size-8 text-muted-foreground"
          :aria-label="`Remove field ${n + 1}`"
          @click="set({ fields: modelValue.fields.filter((_, at) => at !== n) })"
          ><X
        /></Button>
      </div>
      <p v-if="problems[`field-${n}`]" role="alert" class="mt-1 text-[13px] text-destructive">{{ problems[`field-${n}`] }}</p>
    </div>
  </section>
  <Button
    variant="ghost"
    size="sm"
    class="-ml-3 !mt-2 text-muted-foreground"
    data-testid="add-field"
    @click="set({ fields: [...modelValue.fields, { label: '', value: '', hidden: false }] })"
    ><Plus /> Add a field</Button
  >
</template>
