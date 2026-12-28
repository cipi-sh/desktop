<script setup lang="ts">
import { computed, ref } from "vue";

import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Input from "@/components/ui/Input.vue";

import { toHex, utf8 } from "../lib/encode";
import { hash, HASHES, hmac } from "../lib/hash";
import { kept } from "../lib/kept";

const text = kept("hash.text", "");
const key = ref("");
const expected = ref("");

const rows = computed(() =>
  HASHES.filter((h) => !key.value || h.value !== "crc32").map((h) => ({
    label: key.value ? `HMAC ${h.label}` : h.label,
    value: key.value && h.value !== "crc32" ? toHex(hmac(h.value, utf8(key.value), utf8(text.value))) : hash(h.value, text.value),
  })),
);
/** A signature often comes with its name before it: `sha256=…`. */
const wanted = computed(() => expected.value.trim().toLowerCase().replace(/^[a-z0-9-]+[=:]/, ""));
const same = computed(() => rows.value.find((r) => r.value === wanted.value));
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="Text" hint="Every character counts, spaces and new lines too."><TextArea :id="id" class="bg-card" v-model="text" mono :rows="6" autofocus /></Field>
    <div class="grid gap-4 lg:grid-cols-2">
      <Field v-slot="{ id }" label="Secret" optional hint="With one, these are the HMAC a webhook is signed with."><Input :id="id" v-model="key" class="bg-card font-mono text-[13px]" autocomplete="off" /></Field>
      <Field v-slot="{ id }" label="Is it this one?" optional hint="Paste a hash or the signature of a webhook."><Input :id="id" v-model="expected" class="bg-card font-mono text-[13px]" placeholder="sha256=…" /></Field>
    </div>
    <Status v-if="wanted" :tone="same ? 'ok' : 'bad'" data-testid="same">{{ same ? `Yes: it is the ${same.label}` : "No: it is none of these" }}</Status>
    <Section><Details><DetailRow v-for="row in rows" :key="row.label" :label="row.label" :value="row.value" copy /></Details></Section>
    <p class="text-xs text-muted-foreground">MD5 and SHA-1 are fine to compare files, and not to protect anything. For passwords use Password hash.</p>
  </div>
</template>
