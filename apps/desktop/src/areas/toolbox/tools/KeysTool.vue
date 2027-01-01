<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import Section from "@/areas/servers/ui/Section.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";

import { useTool } from "../lib/frame";
import { appKey, madeAt, password, secretHex, secretUrl, ulid, uuid4, uuid7, versionOf } from "../lib/generate";
import { ago, wall } from "../lib/time";
import CopyRows from "../ui/CopyRows.vue";
import Output from "../ui/Output.vue";

/** All of it is made here, and forgotten when the page is left. */
const signs = ref(true);
const length = ref("24");
const make = (): { label: string; hint?: string; value: string }[] => [
  { label: "APP_KEY", hint: "Laravel, AES-256", value: appKey() },
  { label: "Password", hint: `${length.value} characters`, value: password(Number(length.value), signs.value) },
  { label: "Secret", hint: "32 bytes, hexadecimal", value: secretHex(32) },
  { label: "Secret for a URL", hint: "32 bytes, Base64 URL", value: secretUrl(32) },
  { label: "UUID 7", hint: "In order of time", value: uuid7() },
  { label: "UUID 4", hint: "Only random", value: uuid4() },
  { label: "ULID", hint: "In order of time", value: ulid() },
];
const rows = ref(make());
const again = (): void => void (rows.value = make());

const KINDS = {
  uuid7: { label: "UUID 7", make: uuid7 },
  uuid4: { label: "UUID 4", make: uuid4 },
  ulid: { label: "ULID", make: ulid },
  hex: { label: "Secret", make: () => secretHex(32) },
  password: { label: "Password", make: () => password(Number(length.value), signs.value) },
} as const;
const kind = ref<keyof typeof KINDS>("uuid7");
const howMany = ref("50");
const many = ref("");
const fill = (): void => void (many.value = Array.from({ length: Number(howMany.value) }, () => KINDS[kind.value].make()).join("\n"));

const id = ref("");
const reader = ref<HTMLElement | null>(null);
const read = computed(() => {
  const text = id.value.trim();
  const when = madeAt(text);
  if (when) return `${wall(when, true)} UTC, ${ago(when)}`;
  const version = versionOf(text);
  if (version === 4) return "It is a UUID 4: only random, so it does not say when it was made.";
  if (version !== null) return `It is a UUID ${version}. Only a UUID 7 and a ULID are read here.`;
  return "This is not a UUID and not a ULID.";
});

/** An id is read where the ids are read, which may be further down. */
function take(given: string): void {
  id.value = given.trim();
  void nextTick(() => reader.value?.scrollIntoView?.({ block: "nearest" }));
}

useTool("keys", { take, again });
</script>

<template>
  <div class="space-y-7">
    <Section title="New ones, to copy" flush>
      <template #actions>
        <label class="flex items-center gap-2 text-[13px]"><Switch v-model="signs" aria-label="Signs in the password" @update:model-value="again" /> Signs in the password</label>
        <Select v-model="length" class="bg-card text-[13px]" :options="['12', '16', '24', '32', '64'].map((v) => ({ value: v, label: `${v} long` }))" aria-label="Length of the password" @update:model-value="again" />
        <Button size="sm" @click="again"><RefreshCw /> Make others</Button>
      </template>
      <CopyRows :rows="rows" label="New keys and ids" class="!border-0" />
    </Section>
    <div class="grid gap-x-5 gap-y-7 lg:grid-cols-2">
      <Section title="Many at once" description="One on each line, for a seeder or a test.">
        <div class="flex flex-wrap gap-2">
          <Select v-model="howMany" class="h-9" :options="['10', '50', '200', '1000'].map((v) => ({ value: v, label: v }))" aria-label="How many" />
          <Select v-model="kind" class="h-9" :options="Object.entries(KINDS).map(([value, k]) => ({ value: value as keyof typeof KINDS, label: k.label }))" aria-label="Kind" />
          <Button variant="outline" @click="fill">Make them</Button>
        </div>
        <Output v-if="many" :value="many" label="" tall class="mt-3" />
      </Section>
      <div ref="reader">
        <Section title="When was it made?" description="A UUID 7 and a ULID start with their time.">
          <Input v-model="id" class="font-mono text-[13px]" placeholder="Paste a UUID or a ULID" aria-label="UUID or ULID" />
          <p v-if="id.trim()" class="mt-3 text-[13px]" data-testid="made-at">{{ read }}</p>
        </Section>
      </div>
    </div>
  </div>
</template>
