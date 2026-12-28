<script setup lang="ts">
import { computed, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import QrCode from "@/components/ui/QrCode.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { qrSvg } from "@/ipc/client";

import { copyText } from "../lib/copy";
import { kept } from "../lib/kept";

const what = kept<string>("qr.what", "text");
const text = kept("qr.text", "");
const network = kept("qr.network", "");
const password = ref("");
const copied = ref(false);

/** In the code of a network, these characters mean something else. */
const plain = (value: string): string => value.replace(/[\\;,":]/g, "\\$&");
const content = computed(() => (what.value === "wifi" ? (network.value ? `WIFI:T:${password.value ? "WPA" : "nopass"};S:${plain(network.value)};${password.value ? `P:${plain(password.value)};` : ""};` : "") : text.value));

async function copy(): Promise<void> {
  copied.value = await copyText(await qrSvg(content.value));
  setTimeout(() => (copied.value = false), 1600);
}
</script>

<template>
  <div class="space-y-5">
    <SegmentedControl v-model="what" :options="[{ value: 'text', label: 'Address or text' }, { value: 'wifi', label: 'Wi-Fi' }]" aria-label="What is in it" />
    <div class="grid gap-6 md:grid-cols-[1fr_auto]">
      <Field v-if="what === 'text'" v-slot="{ id }" label="Text"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="6" autofocus placeholder="https://" /></Field>
      <div v-else class="space-y-4">
        <Field v-slot="{ id }" label="Network"><Input :id="id" v-model="network" class="bg-card" autofocus /></Field>
        <Field v-slot="{ id }" label="Password" hint="Whoever reads the code reads it too."><Input :id="id" v-model="password" class="bg-card font-mono text-[13px]" autocomplete="off" /></Field>
      </div>
      <div class="w-56">
        <template v-if="content">
          <QrCode :text="content" class="size-56" />
          <Button variant="outline" size="sm" class="mt-3 w-full" @click="copy">{{ copied ? "Copied" : "Copy as SVG" }}</Button>
        </template>
        <div v-else class="grid size-56 place-items-center border border-dashed text-[13px] text-muted-foreground">The code goes here</div>
      </div>
    </div>
  </div>
</template>
