<script setup lang="ts">
import { computed, useId } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import type { DatabaseData, Environment, SshData } from "../api";
import { ENVIRONMENTS } from "../kinds";
import EditorField from "./EditorField.vue";

/** The bare address of a connection, for a build without the full form of the
 *  SSH or database area. What it does not show it leaves as it was. */
const props = defineProps<{ modelValue: SshData | DatabaseData }>();
const emit = defineEmits<{ "update:modelValue": [SshData | DatabaseData]; name: [string] }>();

const id = useId();
const set = (part: Partial<Pick<SshData, "host" | "port" | "username" | "environment">>): void =>
  emit("update:modelValue", { ...props.modelValue, ...part });
const environments = computed(() =>
  (Object.keys(ENVIRONMENTS) as Environment[]).map((value) => ({ value, label: ENVIRONMENTS[value] || "Not set" })),
);
</script>

<template>
  <div class="grid grid-cols-[1fr_104px] gap-3">
    <EditorField label="Host" :for="`${id}-host`">
      <Input
        :id="`${id}-host`"
        :model-value="modelValue.host"
        class="font-mono text-[13px]"
        placeholder="web.example.com"
        @update:model-value="set({ host: $event })"
      />
    </EditorField>
    <EditorField label="Port" :for="`${id}-port`">
      <Input
        :id="`${id}-port`"
        :model-value="String(modelValue.port)"
        class="font-mono text-[13px]"
        inputmode="numeric"
        @update:model-value="set({ port: Number($event.replace(/\D/g, '').slice(0, 5)) })"
      />
    </EditorField>
  </div>
  <EditorField label="Username" :for="`${id}-user`">
    <Input
      :id="`${id}-user`"
      :model-value="modelValue.username"
      class="font-mono text-[13px]"
      @update:model-value="set({ username: $event })"
    />
  </EditorField>
  <EditorField label="Environment" :for="`${id}-environment`">
    <Select
      :id="`${id}-environment`"
      class="h-9 w-full"
      :model-value="modelValue.environment"
      :options="environments"
      @update:model-value="set({ environment: $event })"
    />
  </EditorField>
</template>
