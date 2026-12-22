<script setup lang="ts">
import { Eye, EyeOff, WandSparkles } from "lucide-vue-next";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import GeneratorPanel from "./GeneratorPanel.vue";

/** A field for a secret: hidden until its eye is pressed. With `generate` it
 *  can also make one. */
const props = defineProps<{
  modelValue: string;
  id?: string;
  /** What it holds, for its buttons. */
  label: string;
  placeholder?: string;
  generate?: boolean;
  invalid?: boolean;
  autofocus?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [string]; blur: [] }>();

const shown = ref(false);
const open = ref(false);
const candidate = ref("");
const input = ref<InstanceType<typeof Input> | null>(null);

function use(): void {
  emit("update:modelValue", candidate.value);
  shown.value = true;
  open.value = false;
}

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="relative">
    <Input
      :id="props.id"
      ref="input"
      :model-value="modelValue"
      :type="shown ? 'text' : 'password'"
      :placeholder="placeholder"
      :autofocus="autofocus"
      :class="['font-mono text-[13px]', generate ? 'pr-[74px]' : 'pr-10']"
      :aria-invalid="invalid || undefined"
      autocomplete="off"
      spellcheck="false"
      @update:model-value="emit('update:modelValue', $event)"
      @blur="emit('blur')"
    />
    <div class="absolute inset-y-0 right-0.5 flex items-center">
      <Button
        variant="ghost"
        size="icon"
        class="size-8 text-muted-foreground"
        :aria-label="shown ? `Hide ${label}` : `Show ${label}`"
        :title="shown ? 'Hide' : 'Show'"
        :aria-pressed="shown"
        @click="shown = !shown"
      >
        <EyeOff v-if="shown" />
        <Eye v-else />
      </Button>
      <PopoverRoot v-if="generate" v-model:open="open">
        <PopoverTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="size-8 text-muted-foreground"
            aria-label="Make a password"
            title="Make a password"
            data-testid="open-generator"
          >
            <WandSparkles />
          </Button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            align="end"
            :side-offset="6"
            :collision-padding="12"
            class="z-[60] w-[348px] border border-input bg-popover p-4 text-popover-foreground outline-none"
            aria-label="Make a password"
            @open-auto-focus.prevent
          >
            <GeneratorPanel compact @made="candidate = $event.password" />
            <Button class="mt-4 w-full" data-testid="use-password" @click="use">Use this password</Button>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
    </div>
  </div>
</template>
