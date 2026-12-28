<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, ref } from "vue";

import CopyText from "@/areas/servers/ui/CopyText.vue";
import DetailRow from "@/areas/servers/ui/DetailRow.vue";
import Details from "@/areas/servers/ui/Details.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";

import { appKey, madeAt, password, secretHex, secretUrl, ulid, uuid4, uuid7 } from "../lib/generate";
import { ago, wall } from "../lib/time";
import Output from "../ui/Output.vue";

/** All of it is made here, and forgotten when the page is left. */
const signs = ref(true);
const length = ref("24");
const make = (): { label: string; hint?: string; value: string }[] => [
  { label: "APP_KEY", hint: "Laravel, AES-256", value: appKey() },
  { label: "Password", hint: `${length.value} characters`, value: password(Number(length.value), signs.value) },
  { label: "Secret", hint: "32 bytes, hexadecimal", value: secretHex(32) },
  { label: "Secret for a URL", hint: "32 bytes, Base64 URL", value: secretUrl(32) },
  { label: "UUID 4", hint: "Only random", value: uuid4() },
  { label: "UUID 7", hint: "In order of time", value: uuid7() },
  { label: "ULID", hint: "In order of time", value: ulid() },
];
const rows = ref(make());
const again = (): void => void (rows.value = make());

const KINDS = { "uuid7": uuid7, "uuid4": uuid4, "ulid": ulid } as const;
const kind = ref<keyof typeof KINDS>("uuid7");
const many = ref("");
const fill = (): void => void (many.value = Array.from({ length: 50 }, () => KINDS[kind.value]()).join("\n"));

const id = ref("");
const when = computed(() => madeAt(id.value));
</script>

<template>
  <div class="space-y-6">
    <Section title="New ones">
      <template #actions>
        <label class="flex items-center gap-2 text-[13px]"><Switch v-model="signs" aria-label="Signs in the password" @update:model-value="again" /> Signs in the password</label>
        <Select v-model="length" :options="['12', '16', '24', '32', '64'].map((v) => ({ value: v, label: `${v} long` }))" aria-label="Length of the password" @update:model-value="again" />
        <Button size="sm" @click="again"><RefreshCw /> Again</Button>
      </template>
      <Details><DetailRow v-for="row in rows" :key="row.label" :label="row.label" :hint="row.hint"><CopyText :value="row.value" :label="row.label" /></DetailRow></Details>
    </Section>
    <Section title="Fifty at once">
      <div class="mb-3 flex gap-2">
        <Select v-model="kind" :options="[{ value: 'uuid7', label: 'UUID 7' }, { value: 'uuid4', label: 'UUID 4' }, { value: 'ulid', label: 'ULID' }]" aria-label="Kind" />
        <Button variant="outline" size="sm" @click="fill">Make them</Button>
      </div>
      <Output v-if="many" :value="many" label="" tall />
    </Section>
    <Section title="When was it made?" description="A UUID 7 and a ULID start with their time.">
      <Field v-slot="{ id: field }" label="UUID or ULID"><Input :id="field" v-model="id" class="font-mono text-[13px]" /></Field>
      <p v-if="id.trim()" class="mt-3 text-[13px]" data-testid="made-at">{{ when ? `${wall(when, true)} UTC, ${ago(when)}` : "It does not say when it was made." }}</p>
    </Section>
  </div>
</template>
