<script setup lang="ts">
import { computed } from "vue";

import Input from "@/components/ui/Input.vue";

import Choices from "../../../../ui/Choices.vue";
import Field from "../../../../ui/Field.vue";
import TagInput from "../../../../ui/TagInput.vue";
import SectionLink from "../../SectionLink.vue";
import { assetProblem, keptProblem, problemsOf, routeProblem, withMode, type Form, type Mode } from "./read";

/** How much of the app runs on Lambda, and with what. */
const props = defineProps<{ modelValue: Form; tried: boolean }>();
const emit = defineEmits<{ "update:modelValue": [Form] }>();
const set = (patch: Partial<Form>): void => emit("update:modelValue", { ...props.modelValue, ...patch });
const problems = computed(() => (props.tried ? problemsOf(props.modelValue) : {}));
const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: "offload", label: "A few addresses", hint: "The heavy ones, such as a PDF or an export. The rest stays on this server." },
  { value: "primary", label: "The whole app", hint: "Behind CloudFront. This server stays ready to take it back." },
];
</script>

<template>
  <div class="space-y-5">
    <Choices :model-value="modelValue.mode" label="What runs on Lambda" :options="MODES" @update:model-value="emit('update:modelValue', withMode(modelValue, $event))" />
    <Field v-if="modelValue.mode === 'offload'" v-slot="{ id }" label="Addresses that start with" hint="Up to ten. One that a proxy, a redirect or a static route already uses is refused. A request can hold 4 MB, an answer about 6 MB." :error="problems.routes">
      <TagInput :id="id" :model-value="modelValue.routes" label="Addresses that start with" placeholder="/reports/" :check="routeProblem" :max="10" @update:model-value="set({ routes: $event })" />
    </Field>
    <template v-else>
      <Field v-slot="{ id }" label="Served from S3" optional>
        <TagInput :id="id" :model-value="modelValue.assets" label="Served from S3" placeholder="build" :check="assetProblem" :max="20" @update:model-value="set({ assets: $event })" />
        <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">Files and folders of <span class="font-mono">public/</span>. Left empty, the server finds them. Uploaded files are not among them: move those <SectionLink section="aws">to S3</SectionLink> first.</p>
      </Field>
      <div class="grid items-start gap-4 md:grid-cols-2">
        <Field v-slot="{ id }" label="Stays on this server" optional hint="Up to four starts of addresses, for long work and websockets.">
          <TagInput :id="id" :model-value="modelValue.routesVps" label="Stays on this server" placeholder="/horizon/" :check="keptProblem" :max="4" @update:model-value="set({ routesVps: $event })" />
        </Field>
        <Field v-slot="{ id, invalid }" label="How CloudFront reaches this server" optional hint="A hostname of it, in the app's certificate. Left empty, the public name AWS gave it." :error="problems.origin">
          <Input :id="id" :model-value="modelValue.origin" class="font-mono text-[12.5px]" placeholder="origin.example.com" spellcheck="false" :aria-invalid="invalid" @update:model-value="set({ origin: $event })" />
        </Field>
      </div>
    </template>
    <div class="grid items-start gap-4 sm:grid-cols-3">
      <Field v-slot="{ id, invalid }" label="Memory in MB" :error="problems.memory"><Input :id="id" :model-value="modelValue.memory" inputmode="numeric" :aria-invalid="invalid" @update:model-value="set({ memory: $event.trim() })" /></Field>
      <Field v-slot="{ id, invalid }" label="Longest answer in seconds" :error="problems.timeout"><Input :id="id" :model-value="modelValue.timeout" inputmode="numeric" :aria-invalid="invalid" @update:model-value="set({ timeout: $event.trim() })" /></Field>
      <Field v-slot="{ id, invalid }" label="Requests at a time" hint="Also the most connections to the database." :error="problems.concurrency"><Input :id="id" :model-value="modelValue.concurrency" inputmode="numeric" :aria-invalid="invalid" @update:model-value="set({ concurrency: $event.trim() })" /></Field>
    </div>
  </div>
</template>
