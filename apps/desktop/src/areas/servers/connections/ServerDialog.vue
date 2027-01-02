<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";

import { pasteCipiLink } from "@/areas/vault/cipiLink";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SecretsNote from "@/components/SecretsNote.vue";
import { useToast } from "@/composables/useToast";

import { addServer, editServer, testServer, toServerError, type Draft, type Server, type ServerError } from "../api";
import Check from "../ui/Check.vue";
import CopyText from "../ui/CopyText.vue";
import Field from "../ui/Field.vue";
import FormDialog from "../ui/FormDialog.vue";
import { useFormErrors } from "../useServer";
import { useServers } from "../useServers";
import { importingServers } from "./dialogs";
import { cipiVersion, draftOf, emptyDraft, suggestName, TOKEN_COMMAND } from "./draft";

/**
 * Connects a server, or changes how the app reaches one. It is asked how it is
 * before it is saved, so a wrong address or token is found out here. A server
 * that is only down can be saved all the same.
 */
const props = defineProps<{ open: boolean; server: Server | null }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const router = useRouter();
const toast = useToast();
const { refresh } = useServers();
const errors = useFormErrors(["name", "url", "token", "access_client_id", "access_client_secret"]);

const draft = ref<Draft>(emptyDraft());
const busy = ref<"test" | "save" | null>(null);
const failure = ref<ServerError | null>(null);
const behindAccess = ref(false);
const suggested = computed(() => suggestName(draft.value.url));
const moved = computed(() => props.server !== null && draft.value.url.trim() !== props.server.url);
const ready = computed(() => draft.value.url.trim() !== "" && (draft.value.token.trim() !== "" || (props.server !== null && !moved.value)));

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    draft.value = props.server ? draftOf(props.server) : emptyDraft();
    behindAccess.value = draft.value.access_client_id !== "";
    failure.value = null;
    errors.clear();
  },
  { immediate: true },
);
watch(draft, () => (failure.value = null), { deep: true });

function complete(): Draft {
  const access = behindAccess.value ? {} : { access_client_id: "", access_client_secret: "" };
  return { ...draft.value, name: draft.value.name.trim() || suggested.value, ...access };
}

function refuse(error: ServerError): void {
  errors.set(error);
  if (error.code === "unauthorized" && !errors.fields.value.token) {
    errors.fields.value = { ...errors.fields.value, token: error.message };
    errors.message.value = null;
  }
}

async function submit(): Promise<void> {
  errors.clear();
  busy.value = "test";
  try {
    const status = await testServer(complete(), props.server?.id);
    await save(cipiVersion(status));
  } catch (e) {
    const error = toServerError(e);
    refuse(error);
    failure.value = error.connection ? error : null;
  } finally {
    busy.value = null;
  }
}

async function save(version: string | null): Promise<void> {
  busy.value = "save";
  const saved = props.server ? await editServer(props.server.id, complete()) : await addServer(complete());
  await refresh();
  emit("update:open", false);
  if (props.server) toast.success(`${saved.name} saved`);
  else {
    toast.success(`${saved.name} connected`, version ? `It runs Cipi ${version}` : undefined);
    void router.push(`/servers/${saved.id}`);
  }
}

async function saveAnyway(): Promise<void> {
  try {
    await save(null);
  } catch (e) {
    refuse(toServerError(e));
  } finally {
    busy.value = null;
  }
}

function pasteInstead(): void {
  emit("update:open", false);
  pasteCipiLink();
}
function importInstead(): void {
  emit("update:open", false);
  importingServers.value = true;
}
</script>

<template>
  <FormDialog
    :open="open"
    :title="server ? `Connection to ${server.name}` : 'Connect a server'"
    :action="busy === 'test' ? 'Asking the server' : server ? 'Save' : 'Connect'"
    :busy="busy !== null"
    :disabled="!ready"
    :errors="errors"
    width="lg"
    @update:open="emit('update:open', $event)"
    @submit="submit"
  >
    <Field label="Address of its API" :error="errors.fields.value.url" hint="The domain given to cipi api on the server. If the API is not on yet: sudo cipi api panel.example.com">
      <template #default="{ id, invalid }">
        <Input :id="id" v-model="draft.url" :aria-invalid="invalid" class="font-mono text-[13px]" placeholder="https://panel.example.com" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus />
      </template>
    </Field>

    <Field label="Token" :error="errors.fields.value.token">
      <template #default="{ id, invalid }">
        <Input
          :id="id"
          v-model="draft.token"
          :aria-invalid="invalid"
          type="password"
          class="font-mono text-[13px]"
          :placeholder="server && !moved ? 'Unchanged' : 'Paste the token'"
          autocomplete="off"
        />
        <p class="mb-1.5 mt-2 text-xs leading-relaxed text-muted-foreground">
          <template v-if="moved">The address is another one, so the token is asked again. </template>Run this on the server to make one. It is shown once.
        </p>
        <CopyText :value="TOKEN_COMMAND" label="the command" block />
        <SecretsNote class="mt-2" what="The token" />
      </template>
    </Field>

    <div class="grid gap-4 sm:grid-cols-2">
      <Field label="Name" :error="errors.fields.value.name" hint="Letters, digits, dashes. cipi-cli uses the same one.">
        <template #default="{ id, invalid }">
          <Input :id="id" v-model="draft.name" :aria-invalid="invalid" :placeholder="suggested || 'web-01'" autocomplete="off" spellcheck="false" />
        </template>
      </Field>
      <div class="sm:pt-7"><Check v-model="draft.production" label="Production" hint="Marked wherever it shows, so you notice before you change it." /></div>
    </div>

    <div class="border-t pt-3">
      <button type="button" class="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground" :aria-expanded="behindAccess" @click="behindAccess = !behindAccess">
        <ChevronRight class="size-3.5 transition-transform" :class="behindAccess ? 'rotate-90' : ''" aria-hidden="true" />
        The API is behind Cloudflare Access
      </button>
      <div v-if="behindAccess" class="mt-3 space-y-3">
        <div class="grid gap-4 sm:grid-cols-2">
          <Field label="Client ID" :error="errors.fields.value.access_client_id">
            <template #default="{ id }"><Input :id="id" v-model="draft.access_client_id" class="font-mono text-xs" placeholder="1a2b3c.access" autocomplete="off" spellcheck="false" /></template>
          </Field>
          <Field label="Client secret" :error="errors.fields.value.access_client_secret">
            <template #default="{ id }">
              <Input :id="id" v-model="draft.access_client_secret" type="password" class="font-mono text-xs" :placeholder="server?.access_client_id ? 'Unchanged' : ''" autocomplete="off" />
            </template>
          </Field>
        </div>
        <p class="text-xs text-muted-foreground">Make a service token on the server:</p>
        <CopyText value="sudo cipi zt service-token create desktop --for=api" label="the command" block />
      </div>
    </div>

    <InfoBanner v-if="failure" variant="warning">
      <p>The address and the token could not be checked. If the server is only down for now, save it and the app will find it when it is back.</p>
      <Button variant="outline" size="sm" class="mt-2" :disabled="busy !== null" @click="saveAnyway">Save without checking</Button>
    </InfoBanner>

    <template v-if="!server" #footer-start>
      <button type="button" class="text-brand hover:underline" @click="importInstead">Import from cipi-cli</button>
      <button type="button" class="text-brand hover:underline" @click="pasteInstead">Paste a Cipi link</button>
    </template>
  </FormDialog>
</template>
