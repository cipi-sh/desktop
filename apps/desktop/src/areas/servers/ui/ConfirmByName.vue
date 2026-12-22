<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Input from "@/components/ui/Input.vue";

import type { FormErrors } from "../useServer";
import Field from "./Field.vue";
import FormDialog from "./FormDialog.vue";

/**
 * The question before something that cannot be undone. The button wakes up
 * when the name of the thing has been typed. Say in the slot what is lost.
 */
const props = defineProps<{ open: boolean; title: string; name: string; action: string; busy?: boolean; errors?: FormErrors }>();
const emit = defineEmits<{ "update:open": [boolean]; confirm: [] }>();

const typed = ref("");
const matches = computed(() => typed.value.trim() === props.name);
watch(
  () => props.open,
  () => (typed.value = ""),
);
</script>

<template>
  <FormDialog
    :open="open"
    :title="title"
    :action="action"
    :busy="busy"
    :disabled="!matches"
    :errors="errors"
    danger
    @update:open="emit('update:open', $event)"
    @submit="emit('confirm')"
  >
    <div class="text-[13px] leading-relaxed text-muted-foreground"><slot /></div>
    <Field :label="`Type ${name} to confirm`">
      <template #default="{ id }">
        <Input :id="id" v-model="typed" class="font-mono" autocomplete="off" spellcheck="false" :placeholder="name" />
      </template>
    </Field>
  </FormDialog>
</template>
