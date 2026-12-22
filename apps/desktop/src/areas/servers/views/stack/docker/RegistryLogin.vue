<script setup lang="ts">
import { computed, ref } from "vue";

import Input from "@/components/ui/Input.vue";

import { segment } from "../../../api";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import { useActions, useFormErrors } from "../../../useServer";

const emit = defineEmits<{ close: [] }>();
const { run, isBusy } = useActions();
const errors = useFormErrors(["username", "password"]);
const registry = ref("");
const username = ref("");
const password = ref("");
const ready = computed(() => /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?$/.test(registry.value.trim()) && /^[A-Za-z0-9_][^\s:]{0,199}$/.test(username.value.trim()) && password.value !== "");
const signIn = (): void =>
  void run("docker/registry", (api) => api.put(`/docker/registries/${segment(registry.value.trim())}`, { username: username.value.trim(), password: password.value }), {
    label: `Sign in to ${registry.value.trim()}`,
    done: `Docker is signed in to ${registry.value.trim()}`,
    form: errors,
    refresh: ["docker"],
    accepted: () => emit("close"),
  });
</script>

<template>
  <FormDialog open title="Sign in to a registry" action="Sign in" :busy="isBusy('docker/registry')" :disabled="!ready" :errors="errors" @update:open="emit('close')" @submit="signIn">
    <Field v-slot="{ id }" label="Registry" hint="Its host, such as ghcr.io, registry.gitlab.com or docker.io."><Input :id="id" v-model="registry" class="font-mono" placeholder="ghcr.io" autocomplete="off" spellcheck="false" /></Field>
    <Field v-slot="{ id, invalid }" label="User" :error="errors.fields.value.username"><Input :id="id" v-model="username" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
    <Field v-slot="{ id, invalid }" label="Password or token" hint="A token that reads packages is enough. It goes to Docker on the server and stays there." :error="errors.fields.value.password"><Input :id="id" v-model="password" type="password" autocomplete="new-password" :aria-invalid="invalid" /></Field>
  </FormDialog>
</template>
