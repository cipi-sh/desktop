<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { METHODS } from "../../../lib/balancer";
import { backendProblem, isDomain } from "../../../lib/rules";
import Check from "../../../ui/Check.vue";
import Choices from "../../../ui/Choices.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import ListEditor from "../../../ui/ListEditor.vue";
import { useActions, useFormErrors } from "../../../useServer";

const props = defineProps<{ taken: readonly string[] }>();
const emit = defineEmits<{ close: [] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["name", "domain", "port", "backends"]);

const mode = ref<"http" | "tcp" | "">("http");
const name = ref("");
const domain = ref("");
const port = ref("3307");
const backends = ref<string[]>([]);
const list = ref<{ commit: () => void } | null>(null);
const method = ref("round-robin");
const health = ref(true);
const path = ref("/");
const http = computed(() => mode.value === "http");
watch(mode, () => (method.value = "round-robin"));

const nameProblem = computed(() => {
  if (!name.value) return null;
  if (!/^[a-z][a-z0-9]{2,31}$/.test(name.value)) return "3 to 32 lowercase letters and digits, a letter first";
  return props.taken.includes(name.value) ? "Another balancer has this name" : null;
});
const domainProblem = computed(() => (domain.value && !isDomain(domain.value.trim()) ? "Not a domain" : null));
const portProblem = computed(() => (Number(port.value) >= 1024 && Number(port.value) <= 65535 ? null : "From 1024 to 65535"));
const ready = computed(() => name.value !== "" && !nameProblem.value && (http.value ? domain.value.trim() !== "" && !domainProblem.value : !portProblem.value));

function create(): void {
  list.value?.commit();
  if (!backends.value.length) {
    errors.message.value = "Add at least one server behind it.";
    return;
  }
  const body = {
    name: name.value,
    backends: backends.value,
    method: method.value,
    ...(http.value ? { domain: domain.value.trim().toLowerCase(), ...(health.value ? { health: path.value.trim() || "/" } : {}) } : { tcp: true, port: Number(port.value), ...(health.value ? { health_tcp: true } : {}) }),
  };
  void run("balancers/new", (api) => api.post("/balancers", body), { label: `Create the balancer ${name.value}`, form: errors, refresh: ["balancers"], accepted: () => emit("close") });
}
</script>

<template>
  <FormDialog open width="lg" title="New balancer" action="Create balancer" :busy="isBusy('balancers/new')" :disabled="!ready" :errors="errors" @update:open="emit('close')" @submit="create">
    <Choices
      v-model="mode"
      label="What it balances"
      :options="[
        { value: 'http', label: 'A website', hint: 'A domain with a certificate, checks on a path, a canary, routes by path.' },
        { value: 'tcp', label: 'A TCP port', hint: 'MySQL, PostgreSQL, Valkey, any protocol: a port of this server to the same port of several.' },
      ]"
    />
    <div class="grid gap-4 sm:grid-cols-2">
      <Field v-slot="{ id, invalid }" label="Name" :error="errors.fields.value.name ?? nameProblem"><Input :id="id" v-model="name" class="font-mono" :placeholder="http ? 'shoplb' : 'dblb'" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-if="http" v-slot="{ id, invalid }" label="Domain" hint="Point its DNS at this server." :error="errors.fields.value.domain ?? domainProblem"><Input :id="id" v-model="domain" class="font-mono" placeholder="www.example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-else v-slot="{ id, invalid }" label="Port it listens on" hint="A free one, from 1024." :error="errors.fields.value.port ?? portProblem"><Input :id="id" v-model="port" type="number" min="1024" max="65535" class="font-mono" :aria-invalid="invalid" /></Field>
    </div>
    <ListEditor ref="list" v-model="backends" label="Servers behind it" :placeholder="http ? '10.0.0.11  10.0.0.12:8080' : '10.0.1.21:3306'" :hint="errors.fields.value.backends ?? (http ? 'An address, with its port when it is not 80.' : 'An address and its port.')" :check="backendProblem" />
    <Field v-slot="{ id }" label="How requests are shared"><Select :id="id" v-model="method" class="h-9 w-full text-[13px]" :options="METHODS[http ? 'http' : 'tcp']" /></Field>
    <Check v-model="health" label="Check the servers and leave out those that fail" :hint="http ? 'A request every 10 seconds: out after 3 failures, back after 2 good answers.' : 'A connection every 10 seconds: out after 3 failures, back after 2.'" />
    <Field v-if="health && http" v-slot="{ id }" label="Path to ask"><Input :id="id" v-model="path" class="font-mono" placeholder="/up" /></Field>
  </FormDialog>
</template>
