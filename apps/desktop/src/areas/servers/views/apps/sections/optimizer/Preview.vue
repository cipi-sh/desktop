<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../../../../api";
import { count, size } from "../../../../lib/format";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { useServer } from "../../../../useServer";
import { useApp } from "../../useApp";
import type { Source } from "./rules";

/** One page as the app makes it and as a visitor would get it, with the rules on screen, applied or not. */
const props = defineProps<{ rules: Source | null; blocked: boolean }>();
interface Result {
  changed: boolean;
  added: number;
  removed: number;
  before_bytes: number;
  after_bytes: number;
  diff?: string;
  path: string;
}
const { path: at } = useApp();
const { api } = useServer();
const path = ref("/");
const busy = ref(false);
const problem = ref<string | null>(null);
const result = ref<Result | null>(null);
const lines = computed(() =>
  (result.value?.diff ?? "").split("\n").map((line) => ({ line, tone: /^(\+\+\+|---|@@)/.test(line) ? "text-muted-foreground" : line.startsWith("+") ? "bg-live/15" : line.startsWith("-") ? "bg-destructive/10 text-destructive" : "" })),
);

async function ask(): Promise<void> {
  busy.value = true;
  problem.value = null;
  try {
    result.value = (await api.post<Result>(at("optimizer", "preview"), { path: path.value, ...(props.rules ? { rules: props.rules } : {}) }, { timeout: 60 })).data ?? null;
  } catch (e) {
    result.value = null;
    problem.value = toServerError(e).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Section title="Try a page" :description="rules ? 'With the changes above, not applied yet. Nothing changes for visitors.' : 'As the app makes it, and as a visitor gets it.'">
    <form class="flex gap-2" @submit.prevent="ask">
      <Input v-model="path" class="font-mono text-[12.5px]" aria-label="Page" spellcheck="false" />
      <Button type="submit" variant="outline" :disabled="busy || blocked || !path.startsWith('/')"><Spinner v-if="busy" class="size-4" />Show the difference</Button>
    </form>
    <InfoBanner v-if="problem" variant="destructive" class="mt-3">{{ problem }}</InfoBanner>
    <div v-if="result" class="mt-4" aria-live="polite">
      <p class="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Status :tone="result.changed ? 'ok' : 'idle'">{{ result.changed ? "The rules change it" : "Nothing changes" }}</Status>
        <span class="tnum text-xs text-muted-foreground">{{ count(result.added, "line") }} added, {{ result.removed }} removed, {{ size(result.before_bytes) }} before, {{ size(result.after_bytes) }} after</span>
      </p>
      <div v-if="result.diff" class="scrollbar-slim selectable mt-3 max-h-80 overflow-auto border bg-background py-2 font-mono text-[12px] leading-5" tabindex="0" :aria-label="`What changes on ${result.path}`">
        <p v-for="(row, i) in lines" :key="i" class="min-w-fit whitespace-pre px-3" :class="row.tone">{{ row.line || " " }}</p>
      </div>
    </div>
  </Section>
</template>
