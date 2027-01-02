<script setup lang="ts">
import { computed, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Status from "@/areas/servers/ui/Status.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { toBase64, utf8 } from "../lib/encode";
import { useTool } from "../lib/frame";
import { hmac } from "../lib/hash";
import { claimName, claimTime, readToken, signedWith, standing } from "../lib/jwt";
import { ago, wall } from "../lib/time";
import { errorText } from "../lib/words";
import CopyRows from "../ui/CopyRows.vue";
import Editor from "../ui/Editor.vue";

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

interface Claim {
  label: string;
  hint?: string;
  value: string;
}
const rows = (part: Record<string, unknown>): Claim[] =>
  Object.entries(part).map(([key, value]) => {
    const name = claimName(key);
    return { label: name, hint: name === key ? undefined : key, value: typeof value === "string" ? value : JSON.stringify(value) };
  });
const payload = computed(() => (result.value.token ? rows(result.value.token.payload) : []));
const header = computed(() => (result.value.token ? rows(result.value.token.header) : []));
const time = (row: Claim): Date | null => claimTime(row.hint ?? row.label, Number(row.value));

/** Made now, so that its dates are good. */
function example(): void {
  const part = (value: object): string => toBase64(utf8(JSON.stringify(value)), true);
  const at = Math.floor(Date.now() / 1000);
  const first = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "https://shop.example.com", sub: "1042", name: "Ada Lovelace", scope: "orders:read orders:write", iat: at - 600, exp: at + 3000 })}`;
  secret.value = "example-secret";
  text.value = `${first}.${toBase64(hmac("sha256", utf8(secret.value), utf8(first)), true)}`;
}

useTool("jwt", {
  take: (given) => void (text.value = given.trim()),
  example,
  clear: () => void (text.value = secret.value = ""),
  empty: () => !text.value && !secret.value,
});
</script>

<template>
  <div class="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <div class="min-w-0 space-y-5">
      <Editor v-model="text" label="Token" class="h-64" autofocus :invalid="!!result.problem" placeholder="eyJhbGciOi… With or without Bearer before it." />
      <Field v-slot="{ id }" label="Secret" optional hint="To see whether it signed this token. It stays in this window, and goes when you leave the page."><Input :id="id" v-model="secret" class="bg-card font-mono text-[13px]" autocomplete="off" /></Field>
      <p v-if="result.token && signed !== undefined" data-testid="signed">
        <Status v-if="signed" tone="ok">This secret signed it</Status>
        <Status v-else-if="signed === false" tone="bad">Another secret signed it, or it was changed since</Status>
        <Status v-else tone="idle">{{ result.token.header.alg }} cannot be checked here</Status>
      </p>
    </div>
    <div class="min-w-0">
      <div class="mb-1.5 flex h-6 items-center gap-3">
        <p class="text-[13px] font-medium">What it says</p>
        <Status v-if="state" :tone="state.tone" data-testid="standing">{{ state.text }}</Status>
      </div>
      <InfoBanner v-if="result.problem" variant="destructive">{{ result.problem }}</InfoBanner>
      <p v-else-if="!result.token" class="border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">Who the token is for, who gave it, until when it counts and how it is signed appear here, each to copy.</p>
      <template v-else>
        <CopyRows v-if="payload.length" :rows="payload" label="What the token says">
          <template #default="{ row }">{{ row.value }}<span v-if="time(row)" class="block font-sans text-muted-foreground">{{ wall(time(row)!, true) }} UTC, {{ ago(time(row)!) }}</span></template>
        </CopyRows>
        <p v-else class="border bg-card px-4 py-3 text-[13px] text-muted-foreground">It is empty inside.</p>
        <p class="mb-1.5 mt-5 flex h-6 items-center text-[13px] font-medium">How it is signed</p>
        <CopyRows :rows="header" label="How the token is signed" />
      </template>
    </div>
  </div>
</template>
