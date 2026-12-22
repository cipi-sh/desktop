<script setup lang="ts">
import { Download } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { isDomain, isPort } from "../../../lib/rules";
import Field from "../../../ui/Field.vue";
import Section from "../../../ui/Section.vue";
import { useActions, useFormErrors } from "../../../useServer";

const { run, isBusy } = useActions();
const errors = useFormErrors(["hostname", "port", "implicit"]);
const hostname = ref("");
const port = ref("587");
const implicit = ref("");
const name = computed(() => hostname.value.trim().toLowerCase());
const ready = computed(() => isDomain(name.value) && isPort(port.value) && (!implicit.value.trim() || isPort(implicit.value.trim())));
const install = (): void =>
  void run("mailer", (api) => api.post("/mailer/install", { hostname: name.value, port: Number(port.value), ...(implicit.value.trim() ? { implicit: implicit.value.trim() } : {}) }), {
    label: "Install the mailer",
    confirm: { title: `Install the mailer as ${name.value}?`, body: "Postfix and OpenDKIM are installed, the sign-in port is opened in the firewall, and fail2ban watches the sign-ins. Nothing is sent until there is a domain and a user.", action: "Install mailer", calm: true, icon: Download },
    form: errors,
    refresh: ["mailer"],
  });
</script>

<template>
  <Section title="Cipi Mailer" description="SMTP on this server for your own domains. Apps, here or anywhere, sign in and send; every message is signed with DKIM, and each domain and user has a daily limit.">
    <form class="space-y-4" @submit.prevent="install">
      <div class="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Field v-slot="{ id, invalid }" label="Its name" hint="A name that points to this server, and its reverse DNS." :error="errors.fields.value.hostname"><Input :id="id" v-model="hostname" class="font-mono" placeholder="mail.example.com" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Sign-in port" hint="Another one where 587 is blocked." :error="errors.fields.value.port"><Input :id="id" v-model="port" type="number" min="26" max="65535" class="font-mono" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="TLS port" optional hint="465: encrypted from the first byte." :error="errors.fields.value.implicit"><Input :id="id" v-model="implicit" type="number" min="26" max="65535" class="font-mono" placeholder="465" :aria-invalid="invalid" /></Field>
      </div>
      <p v-if="errors.message.value" class="text-[13px] text-destructive" role="alert">{{ errors.message.value }}</p>
      <Button type="submit" :disabled="!ready || isBusy('mailer')"><Download /> Install mailer</Button>
    </form>
  </Section>
</template>
