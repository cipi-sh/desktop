<script setup lang="ts">
import { Copy, ShieldAlert, ShieldQuestion, ShieldX } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import { copyWithToast } from "@/lib/toastActions";
import { cn } from "@/lib/utils";

import type { HostKeyAsk } from "../attempt";
import { algorithmLabel } from "../lib";

/**
 * Asks about the key a host presents. A new one is a question; a changed one
 * is a warning, and replacing it takes a second, deliberate step.
 */
const props = defineProps<{ ask: HostKeyAsk; busy?: boolean }>();
const emit = defineEmits<{ trust: []; cancel: [] }>();

const checked = ref(false);
watch(
  () => props.ask,
  () => (checked.value = false),
);

const host = computed(() =>
  props.ask.key.port === 22 ? props.ask.key.host : `${props.ask.key.host}:${props.ask.key.port}`,
);
const file = computed(() => {
  const source = props.ask.known?.source;
  return source?.kind === "known_hosts" ? source : null;
});
const algorithm = computed(() => props.ask.key.algorithm.replace(/^ssh-|^ecdsa-sha2-/, "").split("-")[0]);
const checkCommand = computed(
  () =>
    `ssh-keygen -lf /etc/ssh/ssh_host_${algorithm.value.startsWith("nistp") ? "ecdsa" : algorithm.value}_key.pub`,
);
</script>

<template>
  <section
    v-if="ask.problem === 'unknown'"
    class="border bg-card p-5"
    data-testid="host-key-unknown"
    aria-labelledby="host-key-title"
  >
    <div class="flex items-start gap-3">
      <ShieldQuestion class="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <h3 id="host-key-title" class="text-[15px] font-semibold">First time on {{ host }}</h3>
        <p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">
          This is the key it identifies itself with. Nothing has been sent to it yet. If you can, compare it with
          what the server's own console says.
        </p>
      </div>
    </div>
    <dl class="mt-4 border bg-background px-3.5 py-3">
      <dt class="eyebrow">{{ algorithmLabel(ask.key.algorithm) }} fingerprint</dt>
      <dd class="selectable mt-1.5 break-all font-mono text-[13px]">{{ ask.key.fingerprint }}</dd>
    </dl>
    <button
      type="button"
      class="mt-2 flex max-w-full items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      title="Copy the command to run on the server"
      @click="copyWithToast(checkCommand, { title: 'Copied', detail: 'Run it in the console of the server.' })"
    >
      <Copy class="size-3 shrink-0" aria-hidden="true" />
      <span class="truncate font-mono">{{ checkCommand }}</span>
    </button>
    <div class="mt-5 flex items-center gap-2">
      <Button :disabled="busy" data-testid="host-key-trust" @click="emit('trust')">Trust and connect</Button>
      <Button variant="ghost" @click="emit('cancel')">Cancel</Button>
    </div>
  </section>

  <section
    v-else
    class="border border-destructive/50 bg-card"
    role="alert"
    data-testid="host-key-changed"
    aria-labelledby="host-key-title"
  >
    <div class="flex items-start gap-3 border-b border-destructive/30 bg-destructive/10 p-5">
      <component
        :is="ask.problem === 'revoked' ? ShieldX : ShieldAlert"
        class="mt-0.5 size-5 shrink-0 text-destructive"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <h3 id="host-key-title" class="text-[15px] font-semibold text-destructive">
          {{ ask.problem === "revoked" ? "This key has been revoked" : `${host} is not the server you know` }}
        </h3>
        <p v-if="ask.problem === 'revoked'" class="mt-1 text-[13px] leading-relaxed">
          Your known_hosts file says never to accept the key that {{ host }} presents. Cipi stopped before sending
          anything. Ask who runs the server.
        </p>
        <p v-else class="mt-1 text-[13px] leading-relaxed">
          The key it presents has changed. That happens when a server is reinstalled, and also when somebody is
          standing between you and it to read what you type. Cipi stopped before sending anything.
        </p>
      </div>
    </div>
    <div class="p-5">
      <dl class="space-y-3 border bg-background px-3.5 py-3">
        <div v-if="ask.known">
          <dt class="eyebrow">
            Known {{ algorithmLabel(ask.known.algorithm) }} key
          </dt>
          <dd class="selectable mt-1 break-all font-mono text-[13px] text-muted-foreground">
            {{ ask.known.fingerprint }}
          </dd>
          <dd v-if="file" class="mt-0.5 text-xs text-muted-foreground">
            From line {{ file.line }} of <span class="font-mono">{{ file.path }}</span>
          </dd>
        </div>
        <div>
          <dt class="eyebrow">{{ algorithmLabel(ask.key.algorithm) }} key presented now</dt>
          <dd class="selectable mt-1 break-all font-mono text-[13px]">{{ ask.key.fingerprint }}</dd>
        </div>
      </dl>
      <template v-if="ask.problem === 'changed'">
        <label class="mt-4 flex cursor-pointer items-start gap-2.5 text-[13px] leading-relaxed">
          <input v-model="checked" type="checkbox" class="mt-1 accent-[hsl(var(--destructive))]" />
          <span>I know why it changed, and I have compared the new fingerprint with the server's.</span>
        </label>
        <p v-if="file" class="mt-2 text-xs text-muted-foreground">
          The new key is kept in the vault. Cipi does not change {{ file.path }}.
        </p>
      </template>
      <div class="mt-5 flex items-center gap-2">
        <Button variant="outline" data-testid="host-key-stop" @click="emit('cancel')">Don't connect</Button>
        <Button
          v-if="ask.problem === 'changed'"
          variant="ghost"
          :class="cn('text-destructive hover:bg-destructive/10 hover:text-destructive')"
          :disabled="!checked || busy"
          data-testid="host-key-replace"
          @click="emit('trust')"
        >
          Replace the key and connect
        </Button>
      </div>
    </div>
  </section>
</template>
