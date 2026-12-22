<script setup lang="ts">
import { computed } from "vue";

import Input from "@/components/ui/Input.vue";

import type { Balancer, Config } from "../../../lib/balancer";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import Section from "../../../ui/Section.vue";

const props = defineProps<{ modelValue: Config; mode: Balancer["mode"] }>();
const emit = defineEmits<{ "update:modelValue": [Config] }>();
const set = (key: string, value: string | number): void => emit("update:modelValue", { ...props.modelValue, options: { ...props.modelValue.options, [key]: value } });

const FIELDS: Record<string, [label: string, hint: string]> = {
  timeout: ["Answer within, in seconds", "How long a server may take"],
  connect_timeout: ["Connect within, in seconds", ""],
  body: ["Largest upload", "A larger one is refused (413)"],
  retries: ["Other servers tried", "When one fails, for GET and HEAD only"],
  max_fails: ["Failures before a pause", "Requests that one may fail"],
  fail_timeout: ["Pause, in seconds", "How long it is left alone"],
  keepalive: ["Connections kept open", "To the servers, per nginx worker"],
  host: ["Host sent", "Empty: the one of the visitor"],
  sticky_cookie: ["Name of the cookie", ""],
  sticky_ttl: ["Same server for, in seconds", ""],
};
const SWITCHES: Record<string, string> = { buffering: "Buffer the answers", websocket: "Let WebSockets through", verify: "Verify the certificates of the servers", expose: "Say which server answered, in X-Upstream" };
const fields = computed(() => Object.keys(FIELDS).filter((k) => k in props.modelValue.options && (!k.startsWith("sticky") || props.modelValue.method === "sticky")));
const switches = computed(() => Object.keys(SWITCHES).filter((k) => props.mode === "http" && k in props.modelValue.options && (k !== "verify" || props.modelValue.scheme === "https")));
const isNumber = (key: string): boolean => typeof props.modelValue.options[key] === "number";
</script>

<template>
  <Section title="Options" description="They suit most sites as they are. Change one when a page takes long, or uploads are large.">
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field v-for="key in fields" :key="key" v-slot="{ id }" :label="FIELDS[key]?.[0] ?? key" :hint="FIELDS[key]?.[1] || undefined">
        <Input :id="id" :model-value="String(modelValue.options[key])" :type="isNumber(key) ? 'number' : 'text'" class="font-mono text-[13px]" @change="set(key, isNumber(key) ? Number(($event.target as HTMLInputElement).value) : ($event.target as HTMLInputElement).value.trim())" />
      </Field>
    </div>
    <div v-if="switches.length" class="mt-5 grid gap-2.5 sm:grid-cols-2">
      <Check v-for="key in switches" :key="key" :model-value="modelValue.options[key] === 'on'" :label="SWITCHES[key] ?? key" @update:model-value="set(key, $event ? 'on' : 'off')" />
    </div>
  </Section>
</template>
