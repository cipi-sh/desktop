<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useToast } from "@/composables/useToast";

import { removeServer, toServerError, type Server } from "../api";
import Check from "../ui/Check.vue";
import CopyText from "../ui/CopyText.vue";
import FormDialog from "../ui/FormDialog.vue";
import { useFormErrors } from "../useServer";
import { useServers } from "../useServers";

/** Takes a server out of the app. Nothing changes on the server itself. */
const props = defineProps<{ open: boolean; server: Server | null }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const route = useRoute();
const router = useRouter();
const { refresh } = useServers();
const errors = useFormErrors();
const forget = ref(true);
const busy = ref(false);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    forget.value = !props.server?.from_cli;
    errors.clear();
  },
  { immediate: true },
);

async function submit(): Promise<void> {
  const server = props.server;
  if (!server) return;
  busy.value = true;
  try {
    await removeServer(server.id, !forget.value);
    await refresh();
    emit("update:open", false);
    useToast().success(`${server.name} removed from the app`);
    if (route.params.server === server.id) void router.push("/servers");
  } catch (e) {
    errors.set(toServerError(e));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <FormDialog :open="open" :title="`Remove ${server?.name} from the app`" action="Remove server" danger :busy="busy" :errors="errors" @update:open="emit('update:open', $event)" @submit="submit">
    <p class="text-[13px] leading-relaxed text-muted-foreground">The server, its apps and its data are not touched. The app only forgets how to reach it.</p>
    <Check v-model="forget" label="Remove it from cipi-cli too" hint="They share the profile and its token on this computer." />
    <div>
      <p class="mb-1.5 text-xs text-muted-foreground">The token still works until it is revoked on the server:</p>
      <CopyText value="sudo cipi api token revoke desktop" label="the command" block />
    </div>
  </FormDialog>
</template>
