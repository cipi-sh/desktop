<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useDaemon } from "@/composables/useDaemon";
import { MAX_PORT, MIN_PORT, useFallbackPorts } from "@/composables/useFallbackPorts";
import { useTld } from "@/composables/useTld";
import { useToast } from "@/composables/useToast";

/**
 * Shown when the service runs but another program holds its web or DNS ports:
 * pick free ones, or leave it for later. Renders nothing when all is well.
 */
const { connected, report } = useDaemon();
const { applyAndRestart, validate, validateLoopback } = useFallbackPorts();
const tld = useTld();
const toast = useToast();

const http = ref("");
const https = ref("");
const dns = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
const skipped = ref(false);
const webUnbound = computed(() => report.value?.web_unbound ?? null);
const dnsUnbound = computed(() => report.value?.dns_unbound ?? null);
const shown = computed(
  () =>
    busy.value ||
    (connected.value === true && (webUnbound.value !== null || dnsUnbound.value !== null) && !skipped.value),
);

watch(
  [webUnbound, dnsUnbound],
  ([web, port]) => {
    if (web && !http.value) {
      http.value = String(web.http);
      https.value = String(web.https);
    }
    if (port !== null && !dns.value) dns.value = String(port);
  },
  { immediate: true },
);

async function save(): Promise<void> {
  const changes: Parameters<typeof applyAndRestart>[0] = {};
  if (webUnbound.value !== null) {
    error.value = validate(Number(http.value), Number(https.value));
    if (error.value) return;
    changes.web = { http: Number(http.value), https: Number(https.value) };
  }
  if (dnsUnbound.value !== null) {
    error.value = validateLoopback("DNS", Number(dns.value));
    if (error.value) return;
    changes.dns = Number(dns.value);
  }
  busy.value = true;
  try {
    const result = await applyAndRestart(changes);
    if (result.ok) toast.success("The new ports work");
    else error.value = result.message ?? "These ports are taken too. Try others.";
  } finally {
    busy.value = false;
  }
}

const FIELD = "w-24 font-mono";
</script>

<template>
  <form v-if="shown" class="border border-warning/50 bg-warning/5 p-4" data-testid="port-fix" @submit.prevent="save">
    <p class="text-[13.5px] font-semibold">Another program is using the ports Cipi needs</p>
    <p class="mt-1 text-[13px] text-muted-foreground">
      <template v-if="webUnbound !== null">Your sites need two free ports from {{ MIN_PORT }} up. </template>
      <template v-if="dnsUnbound !== null">
        Without a free DNS port, addresses that end in .{{ tld }} do not work.
      </template>
    </p>
    <div class="mt-3 flex flex-wrap items-end gap-3">
      <template v-if="webUnbound !== null">
        <label class="text-xs font-medium">
          HTTP
          <Input v-model="http" type="number" inputmode="numeric" :min="MIN_PORT" :max="MAX_PORT" :disabled="busy" :class="[FIELD, 'mt-1 block']" />
        </label>
        <label class="text-xs font-medium">
          HTTPS
          <Input v-model="https" type="number" inputmode="numeric" :min="MIN_PORT" :max="MAX_PORT" :disabled="busy" :class="[FIELD, 'mt-1 block']" />
        </label>
      </template>
      <label v-if="dnsUnbound !== null" class="text-xs font-medium">
        DNS
        <Input v-model="dns" type="number" inputmode="numeric" min="1" :max="MAX_PORT" :disabled="busy" :class="[FIELD, 'mt-1 block']" />
      </label>
      <Button type="submit" variant="outline" :disabled="busy"><Spinner v-if="busy" class="!size-3.5" /> Use these ports</Button>
      <Button type="button" variant="ghost" :disabled="busy" @click="skipped = true">Leave it for later</Button>
    </div>
    <p v-if="error" role="alert" class="mt-2 text-[13px] text-destructive">{{ error }}</p>
  </form>
</template>
