<script setup lang="ts">
import { computed } from "vue";

import Select from "@/components/ui/Select.vue";

import type { Auth } from "../lib/model";
import type { Scope } from "../lib/variables";
import VarInput from "./VarInput.vue";

/** How a request says who is asking. */
const props = defineProps<{ modelValue: Auth; scope: Scope; inherited?: Auth | null }>();
const emit = defineEmits<{ "update:modelValue": [Auth]; enter: [] }>();

const NAMES: Record<Auth["type"], string> = { inherit: "As the collection", none: "Nobody", bearer: "Bearer token", basic: "Username and password", key: "API key" };
const options = computed(() => (Object.keys(NAMES) as Auth["type"][]).filter((t) => t !== "inherit" || props.inherited !== undefined).map((value) => ({ value, label: NAMES[value] })));
const FRESH: Record<Auth["type"], Auth> = {
  inherit: { type: "inherit" }, none: { type: "none" }, bearer: { type: "bearer", token: "{{token}}" }, basic: { type: "basic", username: "", password: "" }, key: { type: "key", name: "X-Api-Key", value: "{{api_key}}", in: "header" },
};
const put = (patch: object): void => emit("update:modelValue", { ...props.modelValue, ...patch } as Auth);
const row = "grid grid-cols-[150px_1fr] items-center gap-3";
const label = "text-[13px] text-muted-foreground";
</script>

<template>
  <div class="flex max-w-2xl flex-col gap-3">
    <div :class="row"><span :class="label">Signs in with</span><Select :model-value="modelValue.type" :options="options" class="w-60 text-[13px]" aria-label="Signs in with" data-testid="auth-type" @update:model-value="(t) => emit('update:modelValue', { ...FRESH[t] })" /></div>
    <p v-if="modelValue.type === 'inherit'" class="pl-[162px] text-[13px] text-muted-foreground">{{ !inherited || inherited.type === "none" ? "The collection signs in with nothing. Set it once there, and every request has it." : `The collection uses: ${NAMES[inherited.type]}.` }}</p>
    <div v-else-if="modelValue.type === 'bearer'" :class="row"><span :class="label">Token</span><VarInput :model-value="modelValue.token" :scope="scope" label="Token" secret @update:model-value="(token) => put({ token })" @enter="emit('enter')" /></div>
    <template v-else-if="modelValue.type === 'basic'">
      <div :class="row"><span :class="label">Username</span><VarInput :model-value="modelValue.username" :scope="scope" label="Username" @update:model-value="(username) => put({ username })" @enter="emit('enter')" /></div>
      <div :class="row"><span :class="label">Password</span><VarInput :model-value="modelValue.password" :scope="scope" label="Password" secret @update:model-value="(password) => put({ password })" @enter="emit('enter')" /></div>
    </template>
    <template v-else-if="modelValue.type === 'key'">
      <div :class="row"><span :class="label">Name</span><div class="flex gap-2"><VarInput class="flex-1" :model-value="modelValue.name" :scope="scope" label="Name of the key" @update:model-value="(name) => put({ name })" /><Select :model-value="modelValue.in" :options="[{ value: 'header', label: 'In a header' }, { value: 'query', label: 'In the address' }]" class="text-[13px]" aria-label="Where it goes" @update:model-value="(where) => put({ in: where })" /></div></div>
      <div :class="row"><span :class="label">Value</span><VarInput :model-value="modelValue.value" :scope="scope" label="Value of the key" secret @update:model-value="(value) => put({ value })" @enter="emit('enter')" /></div>
    </template>
  </div>
</template>
