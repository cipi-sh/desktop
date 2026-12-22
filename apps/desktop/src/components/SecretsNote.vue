<script setup lang="ts">
import { invoke } from "@tauri-apps/api/core";
import { computed, onMounted, ref } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";

/** Where a secret typed in a form will be kept. A computer without a keyring
 *  gets a warning, since anything running as the user can read the file. */
const props = defineProps<{ what: string }>();

const store = ref<string | null>(null);
const text = computed(() => {
  if (store.value === "keychain") return `${props.what} is kept in the macOS Keychain.`;
  if (store.value === "secret_service") return `${props.what} is kept in the system keyring.`;
  return null;
});
onMounted(async () => {
  store.value = await invoke<string>("secret_store").catch(() => null);
});
</script>

<template>
  <InfoBanner v-if="store === 'file'" variant="warning" data-testid="secrets-in-file">
    This computer has no keyring that Cipi can use, so {{ what.charAt(0).toLowerCase() + what.slice(1) }} is kept in a plain file that only your user can open.
  </InfoBanner>
  <p v-else-if="text" class="text-xs text-muted-foreground" data-testid="secrets-kept">{{ text }}</p>
</template>
