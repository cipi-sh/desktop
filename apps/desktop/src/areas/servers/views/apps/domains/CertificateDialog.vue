<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors } from "../../../useServer";
import { useApp } from "../useApp";
import { pemProblems, type OwnCertificate, type Pem } from "./certificate";

/** Installs a certificate bought or made elsewhere. The key goes to the server
 *  once and is forgotten here as soon as the dialog closes. */
const props = defineProps<{ open: boolean; next: boolean }>();
const emit = defineEmits<{ "update:open": [boolean]; installed: [OwnCertificate, string[]] }>();

const { path, key: appKey } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors([]);
const pem = reactive<Pem>({ certificate: "", key: "", chain: "" });
const tried = ref(false);
const wrong = computed(() => pemProblems(pem));
const error = (field: keyof Pem): string | null => (tried.value || pem[field].trim() !== "" ? (wrong.value[field] ?? null) : null);

watch(
  () => props.open,
  () => {
    Object.assign(pem, { certificate: "", key: "", chain: "" });
    tried.value = false;
    errors.clear();
  },
);

async function submit(): Promise<void> {
  tried.value = true;
  if (Object.keys(wrong.value).length) return;
  const body: Record<string, string> = { certificate: pem.certificate, private_key: pem.key };
  if (pem.chain.trim()) body.chain = pem.chain;
  await run("ssl/custom", (api) => api.put(path("ssl", "custom"), body), {
    label: "Install the certificate",
    done: "Certificate installed",
    refresh: [appKey],
    form: errors,
    after: (reply) => {
      emit("installed", (reply.data ?? {}) as OwnCertificate, Array.isArray(reply.notes) ? reply.notes.map(String) : []);
      emit("update:open", false);
    },
  });
}
</script>

<template>
  <FormDialog :open="open" :title="next ? 'Install the next certificate' : 'Install your own certificate'" action="Install" width="lg" :busy="isBusy('ssl/custom')" :errors="errors" @update:open="emit('update:open', $event)" @submit="submit">
    <Field v-slot="{ id }" label="Certificate" :error="error('certificate')" hint="In PEM, with its chain after it: the fullchain.pem an authority gives.">
      <TextArea :id="id" v-model="pem.certificate" :rows="5" mono autocapitalize="off" autocomplete="off" placeholder="-----BEGIN CERTIFICATE-----" />
    </Field>
    <Field v-slot="{ id }" label="Private key" :error="error('key')" hint="In PEM, without a passphrase. It goes to the server once; the app does not keep it.">
      <TextArea :id="id" v-model="pem.key" :rows="4" mono autocapitalize="off" autocomplete="off" placeholder="-----BEGIN PRIVATE KEY-----" />
    </Field>
    <Field v-slot="{ id }" label="Chain" optional :error="error('chain')" hint="The certificates of the authority, when they are not after yours above.">
      <TextArea :id="id" v-model="pem.chain" :rows="3" mono autocapitalize="off" autocomplete="off" placeholder="-----BEGIN CERTIFICATE-----" />
    </Field>
  </FormDialog>
</template>
