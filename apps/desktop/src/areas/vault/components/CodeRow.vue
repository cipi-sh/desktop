<script setup lang="ts">
import { Check, Copy } from "lucide-vue-next";
import { computed, onUnmounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";

import { copyCode } from "../actions";
import { vaultCode } from "../api";
import { spaced, useCode } from "./useCode";

/** A one-time code of a login, with the time it has left. */
const props = defineProps<{ itemId: string; at: number; name: string }>();

const { code, left, problem } = useCode(
  () => [props.itemId, props.at],
  () => vaultCode(props.itemId, props.at),
);
/** A name of the user's own does not say what the digits are. */
const named = computed(() => !props.name.startsWith("One-time code"));
const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
  copied.value = await copyCode(props.itemId, props.at, props.name);
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1500);
}
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <div
    class="group flex min-h-[62px] items-center gap-1 border-b pr-2 transition-colors last:border-b-0 hover:bg-accent/50"
    data-testid="field-totp"
  >
    <button
      type="button"
      class="min-w-0 flex-1 self-stretch py-2 pl-4 pr-2 text-left focus-visible:outline-offset-[-2px]"
      :aria-label="`Copy ${name}`"
      :disabled="!code"
      @click="copy"
    >
      <span class="block text-xs text-muted-foreground">{{ name }}<span v-if="named" class="text-faint"> · one-time code</span></span>
      <span v-if="problem" class="mt-0.5 block text-[13px] text-destructive">{{ problem }}</span>
      <span v-else class="mt-0.5 block font-mono text-lg font-medium leading-6 tracking-[1px] tabular-nums">
        {{ code ? spaced(code.code) : "··· ···" }}
      </span>
    </button>
    <span
      v-if="code"
      class="flex w-[88px] items-center gap-2 pr-1 font-mono text-xs tabular-nums"
      :class="left <= 5 ? 'text-warning' : 'text-muted-foreground'"
      :title="`Changes in ${left} seconds`"
    >
      <span class="h-1 flex-1 bg-input/60" aria-hidden="true">
        <span
          class="block h-full transition-[width] duration-500 ease-linear"
          :class="left <= 5 ? 'bg-warning' : 'bg-live'"
          :style="{ width: `${(left / code.period) * 100}%` }"
        />
      </span>
      {{ left }}s
    </span>
    <Button
      variant="ghost"
      size="icon"
      class="size-8 text-muted-foreground"
      tabindex="-1"
      aria-hidden="true"
      title="Copy"
      @click="copy"
    >
      <Check v-if="copied" class="text-success" />
      <Copy v-else />
    </Button>
  </div>
</template>
