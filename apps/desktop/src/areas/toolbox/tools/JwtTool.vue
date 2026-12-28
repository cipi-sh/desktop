<script setup lang="ts">
import { computed, ref } from "vue";

import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Input from "@/components/ui/Input.vue";

import { claimName, claimTime, readToken, signedWith, standing } from "../lib/jwt";
import { ago, wall } from "../lib/time";
import { errorText } from "../lib/words";

/** A token opens doors: it is not kept when the page is left. */
const text = ref("");
const secret = ref("");

const result = computed(() => {
  if (!text.value.trim()) return { token: null, problem: null };
  try {
    return { token: readToken(text.value), problem: null };
  } catch (error) {
    return { token: null, problem: errorText(error) };
  }
});
const state = computed(() => (result.value.token ? standing(result.value.token) : null));
const signed = computed(() => {
  if (!result.value.token || !secret.value) return undefined;
  try {
    return signedWith(result.value.token, secret.value);
  } catch {
    return false;
  }
});
const rows = (part: Record<string, unknown>): { key: string; label: string; value: string; time: Date | null }[] =>
  Object.entries(part).map(([key, value]) => ({ key, label: claimName(key), value: typeof value === "string" ? value : JSON.stringify(value), time: claimTime(key, value) }));
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="Token" :error="result.problem"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="5" autofocus placeholder="eyJhbGciOi…" /></Field>
    <template v-if="result.token && state">
      <Status :tone="state.tone" data-testid="standing">{{ state.text }}</Status>
      <Section title="What it says">
        <Details>
          <DetailRow v-for="row in rows(result.token.payload)" :key="row.key" :label="row.label" :hint="row.label === row.key ? undefined : row.key">
            <span class="selectable break-all font-mono text-[12.5px]">{{ row.value }}</span>
            <span v-if="row.time" class="ml-3 text-muted-foreground">{{ wall(row.time, true) }} UTC, {{ ago(row.time) }}</span>
          </DetailRow>
        </Details>
      </Section>
      <Section title="How it is signed">
        <Details><DetailRow v-for="row in rows(result.token.header)" :key="row.key" :label="row.label" :value="row.value" mono /></Details>
        <div class="mt-4 max-w-xl">
          <Field v-slot="{ id }" label="Secret" optional hint="To see whether it signed this token. It stays in this window."><Input :id="id" v-model="secret" class="font-mono text-[13px]" autocomplete="off" /></Field>
          <p v-if="signed !== undefined" class="mt-3" data-testid="signed">
            <Status v-if="signed" tone="ok">This secret signed it</Status>
            <Status v-else-if="signed === false" tone="bad">Another secret signed it, or it was changed since</Status>
            <Status v-else tone="idle">{{ result.token.header.alg }} cannot be checked here</Status>
          </p>
        </div>
      </Section>
    </template>
  </div>
</template>
