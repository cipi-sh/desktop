<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError, type ServerApi } from "../../../../api";
import { ago } from "../../../../lib/format";
import Section from "../../../../ui/Section.vue";
import Status, { type Tone } from "../../../../ui/Status.vue";
import { useServer } from "../../../../useServer";

export interface CheckLine {
  status?: string;
  item?: string;
  hint?: string;
}

/** What the server checks when asked, because it takes a while: what fails first, with what to do about it. */
const props = defineProps<{ title: string; description: string; read: (api: ServerApi) => Promise<{ checks?: CheckLine[] }> }>();
const { api } = useServer();
const checks = ref<CheckLine[] | null>(null);
const at = ref("");
const busy = ref(false);
const problem = ref("");

const ORDER = ["fail", "warn", "info", "ok"];
const SAID: Record<string, { tone: Tone; word: string }> = { fail: { tone: "bad", word: "Missing" }, warn: { tone: "warn", word: "Look at it" }, info: { tone: "idle", word: "Good to know" }, ok: { tone: "ok", word: "Fine" } };
const rank = (check: CheckLine): number => ORDER.indexOf(check.status ?? "info");
const sorted = computed(() => [...(checks.value ?? [])].sort((a, b) => rank(a) - rank(b)));

async function check(): Promise<void> {
  busy.value = true;
  problem.value = "";
  try {
    checks.value = (await props.read(api)).checks ?? [];
    at.value = new Date().toISOString();
  } catch (e) {
    problem.value = toServerError(e).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Section :title="title" :description="description" flush>
    <template #actions>
      <span v-if="at" class="text-xs text-muted-foreground">Checked {{ ago(at) }}</span>
      <Button variant="outline" size="sm" :disabled="busy" @click="check"><Spinner v-if="busy" class="size-4" />{{ checks ? "Check again" : "Check" }}</Button>
    </template>
    <InfoBanner v-if="problem" variant="destructive" class="m-4">{{ problem }}</InfoBanner>
    <p v-if="!checks" class="px-5 py-6 text-[13px] text-muted-foreground">{{ busy ? "Checking. It can take a minute." : "Not checked yet." }}</p>
    <p v-else-if="!sorted.length" class="px-5 py-6 text-[13px] text-muted-foreground">Nothing to check.</p>
    <ul v-else class="divide-y">
      <li v-for="(line, i) in sorted" :key="i" class="flex items-start gap-4 px-5 py-2.5 text-[13px]">
        <Status class="w-28 shrink-0" :tone="SAID[line.status ?? 'info']?.tone ?? 'idle'">{{ SAID[line.status ?? "info"]?.word ?? line.status }}</Status>
        <span class="selectable min-w-0 flex-1 leading-relaxed">{{ line.item }}<span v-if="line.hint" class="block text-muted-foreground">{{ line.hint }}</span></span>
      </li>
    </ul>
  </Section>
</template>
