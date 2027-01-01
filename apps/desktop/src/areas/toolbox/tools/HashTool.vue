<script setup lang="ts">
import { computed, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Input from "@/components/ui/Input.vue";

import { toBase64, toHex, utf8 } from "../lib/encode";
import { useTool } from "../lib/frame";
import { digest, HASHES, hmac } from "../lib/hash";
import { kept } from "../lib/kept";
import CopyRows from "../ui/CopyRows.vue";
import Editor from "../ui/Editor.vue";

const text = kept("hash.text", "");
const key = ref("");
const expected = ref("");

const all = computed(() =>
  HASHES.filter((h) => !key.value || h.value !== "crc32").map((h) => {
    const raw = key.value && h.value !== "crc32" ? hmac(h.value, utf8(key.value), utf8(text.value)) : digest(h.value, utf8(text.value));
    return { label: key.value ? `HMAC ${h.label}` : h.label, value: toHex(raw), base64: toBase64(raw) };
  }),
);
/** A signature often comes with its name before it: `sha256=…`. */
const wanted = computed(() => expected.value.trim().replace(/^[a-z0-9-]+[=:]\s*/i, ""));
/** Some services write it in Base64, where capitals count. */
const same = computed(() => all.value.find((r) => r.value === wanted.value.toLowerCase() || r.base64 === wanted.value));

/** A hash is one to compare with, and anything else is a text to hash. */
function take(given: string): void {
  if (/^\s*([a-z0-9-]+[=:]\s*)?([0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}|[0-9a-f]{128})\s*$/i.test(given)) expected.value = given.trim();
  else text.value = given;
}

function example(): void {
  text.value = '{"event":"order.paid","order":1042}';
  key.value = "whsec_example";
  expected.value = `sha256=${toHex(hmac("sha256", utf8(key.value), utf8(text.value)))}`;
}

useTool("hash", { take, example, clear: () => void (text.value = key.value = expected.value = ""), empty: () => !text.value && !key.value && !expected.value });
</script>

<template>
  <div class="space-y-5">
    <div class="grid gap-5 lg:grid-cols-2">
      <Editor v-model="text" label="Text" autofocus placeholder="Write or paste a text. Every character counts, spaces and new lines too." />
      <div class="min-w-0">
        <p class="mb-1.5 flex h-6 items-center text-[13px] font-medium">{{ key ? "Signed with the secret" : "Its hashes" }}</p>
        <CopyRows v-if="text" :rows="all" label="The hashes of the text" />
        <p v-else class="border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">MD5, SHA-1, SHA-256, SHA-512 and CRC-32 appear here, each to copy. With a secret they become the HMAC a webhook is signed with.</p>
      </div>
    </div>
    <div class="grid gap-x-5 gap-y-4 lg:grid-cols-2">
      <Field v-slot="{ id }" label="Secret" optional hint="The one of the webhook, to get its signature."><Input :id="id" v-model="key" class="bg-card font-mono text-[13px]" autocomplete="off" /></Field>
      <Field v-slot="{ id }" label="Is it this one?" optional hint="Paste a hash, or the signature a webhook came with.">
        <Input :id="id" v-model="expected" class="bg-card font-mono text-[13px]" placeholder="sha256=…" />
        <p v-if="wanted" class="mt-2">
          <Status v-if="!text" tone="idle" data-testid="same">Write the text it should be the hash of</Status>
          <Status v-else :tone="same ? 'ok' : 'bad'" data-testid="same">{{ same ? `Yes: it is the ${same.label}` : "No: it is none of these" }}</Status>
        </p>
      </Field>
    </div>
    <p class="text-xs leading-relaxed text-muted-foreground">MD5 and SHA-1 are fine to compare files, and not to protect anything. For the passwords of your users there is <RouterLink to="/toolbox/password" class="text-brand hover:underline">Password hash</RouterLink>.</p>
  </div>
</template>
