<script setup lang="ts">
import { Pause, Play, RefreshCw, Search } from "lucide-vue-next";
import { computed, onUnmounted, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../api";
import { matching } from "../lib/lines";
import Terminal from "./Terminal.vue";

/**
 * A log of a server: its last lines, a filter over them, and "follow", which
 * reads it again every few seconds while the window is in view. `source`
 * names the log: a change of it starts over.
 */
const props = withDefaults(
  defineProps<{
    source: string;
    title: string;
    read: () => Promise<string[]>;
    file?: string;
    height?: string;
    everyMs?: number;
    autoFollow?: boolean;
    /** What it means that there is nothing in it. */
    empty?: string;
  }>(),
  { height: "28rem", everyMs: 5000, file: undefined, empty: "This log is empty." },
);

const lines = ref<string[]>([]);
const loading = ref(true);
const reading = ref(false);
const error = ref<string | null>(null);
const filter = ref("");
const follow = ref(props.autoFollow);
const shown = computed(() => matching(lines.value, filter.value));
let turn = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

async function read(): Promise<void> {
  const mine = ++turn;
  clearTimeout(timer);
  reading.value = true;
  try {
    const next = await props.read();
    if (mine !== turn) return;
    lines.value = next;
    error.value = null;
  } catch (e) {
    if (mine !== turn) return;
    error.value = toServerError(e).message;
  } finally {
    if (mine === turn) {
      loading.value = false;
      reading.value = false;
      schedule();
    }
  }
}

function schedule(): void {
  clearTimeout(timer);
  if (!follow.value) return;
  timer = setTimeout(() => (document.visibilityState === "hidden" ? schedule() : void read()), props.everyMs);
}

watch(
  () => props.source,
  () => {
    lines.value = [];
    loading.value = true;
    void read();
  },
  { immediate: true },
);
watch(follow, (on) => (on ? void read() : clearTimeout(timer)));
onUnmounted(() => {
  turn += 1;
  clearTimeout(timer);
});

defineExpose({ read });
</script>

<template>
  <div class="flex min-h-0 flex-col gap-3" :class="height === 'fill' ? 'h-full' : ''">
    <div class="flex flex-wrap items-center gap-2">
      <slot name="picker" />
      <div class="relative min-w-[180px] flex-1">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <Input v-model="filter" class="h-8 pl-8 text-[13px]" placeholder="Filter these lines" aria-label="Filter these lines" />
      </div>
      <Button variant="outline" size="sm" :aria-pressed="follow" @click="follow = !follow">
        <component :is="follow ? Pause : Play" /> {{ follow ? "Stop following" : "Follow" }}
      </Button>
      <Button variant="outline" size="sm" :disabled="reading" @click="read"><RefreshCw :class="reading ? 'animate-spin' : ''" /> Refresh</Button>
    </div>
    <InfoBanner v-if="error" variant="destructive">{{ error }}</InfoBanner>
    <div v-if="loading" class="terminal grid place-items-center border border-[#232d27]" :style="{ height: height === 'fill' ? '100%' : height }"><Spinner class="size-5" /></div>
    <Terminal
      v-else
      class="flex-1"
      :lines="shown"
      :title="title"
      :subtitle="filter ? `${shown.length} of ${lines.length} lines` : `${lines.length} lines`"
      :height="height"
      :file="file"
      :empty="filter && lines.length ? 'No line holds that.' : empty"
      follow
    />
  </div>
</template>
