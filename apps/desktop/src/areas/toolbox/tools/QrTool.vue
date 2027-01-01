<script setup lang="ts">
import { computed, ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Input from "@/components/ui/Input.vue";
import QrCode from "@/components/ui/QrCode.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { qrSvg } from "@/ipc/client";

import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import CopyButton from "../ui/CopyButton.vue";
import Editor from "../ui/Editor.vue";

const what = kept<string>("qr.what", "text");
const text = kept("qr.text", "");
const network = kept("qr.network", "");
const password = ref("");

/** In the code of a network, these characters mean something else. */
const plain = (value: string): string => value.replace(/[\\;,":]/g, "\\$&");
const content = computed(() => (what.value === "wifi" ? (network.value ? `WIFI:T:${password.value ? "WPA" : "nopass"};S:${plain(network.value)};${password.value ? `P:${plain(password.value)};` : ""};` : "") : text.value));

function take(given: string): void {
  what.value = "text";
  text.value = given.trim();
}

function example(): void {
  if (what.value === "wifi") {
    network.value = "Office guests";
    password.value = "boots-for-the-hills";
  } else text.value = "https://example.com/menu";
}

useTool("qr", { take, example, clear: () => void (text.value = network.value = password.value = ""), empty: () => !text.value && !network.value && !password.value });
</script>

<template>
  <div class="space-y-5">
    <SegmentedControl v-model="what" :options="[{ value: 'text', label: 'Address or text' }, { value: 'wifi', label: 'Wi-Fi network' }]" size="md" aria-label="What is in it" />
    <div class="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto]">
      <Editor v-if="what === 'text'" v-model="text" label="Address or text" autofocus placeholder="https://example.com" />
      <div v-else class="space-y-4">
        <Field v-slot="{ id }" label="Name of the network"><Input :id="id" v-model="network" class="bg-card" autofocus /></Field>
        <Field v-slot="{ id }" label="Password" hint="Whoever reads the code reads it too. Leave it empty for an open network."><Input :id="id" v-model="password" class="bg-card font-mono text-[13px]" autocomplete="off" /></Field>
      </div>
      <div class="w-64">
        <p class="mb-1.5 flex h-6 items-center text-[13px] font-medium">QR code</p>
        <template v-if="content">
          <QrCode :text="content" class="size-64" />
          <CopyButton big label="Copy as SVG" class="mt-3 w-full" :value="() => qrSvg(content)" />
        </template>
        <p v-else class="grid size-64 place-items-center border border-dashed border-input px-6 text-center text-[13px] leading-relaxed text-muted-foreground">It appears here as you write, to scan or to copy as SVG.</p>
      </div>
    </div>
  </div>
</template>
