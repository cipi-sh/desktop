<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { readAddress, withQuery } from "../lib/address";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import CopyButton from "../ui/CopyButton.vue";
import CopyRows from "../ui/CopyRows.vue";
import Editor from "../ui/Editor.vue";
import NextSteps, { type Step } from "../ui/NextSteps.vue";

const text = kept("address.text", "");
const result = computed(() => {
  if (!text.value.trim()) return { parts: null, problem: null };
  try {
    return { parts: readAddress(text.value), problem: null };
  } catch (error) {
    return { parts: null, problem: errorText(error) };
  }
});

function change(at: number, more: { name?: string; value?: string } | null): void {
  const query = [...(result.value.parts?.query ?? [])];
  if (more === null) query.splice(at, 1);
  else query[at] = { ...(query[at] ?? { name: "", value: "" }), ...more };
  text.value = withQuery(text.value, query);
}
const add = (): void => change(result.value.parts?.query.length ?? 0, { name: "name", value: "" });

const web = computed(() => /^https?$/.test(result.value.parts?.rows.find((r) => r.label === "Scheme")?.value ?? ""));
const next = computed<Step[]>(() => {
  if (!web.value) return [];
  const at = text.value.trim();
  return [
    { tool: "site", act: "Check the page", text: at },
    { tool: "request", act: "Open it as a request", text: at },
    { tool: "qr", act: "Make a QR code", text: at },
  ];
});

useTool("address", {
  take: (given) => void (text.value = given.trim()),
  example: () => void (text.value = "https://ada:secret@shop.example.com:8443/boots/hiking?size=42&sort=price&utm_source=mail#reviews"),
  clear: () => void (text.value = ""),
  empty: () => !text.value,
});
</script>

<template>
  <div class="space-y-5">
    <Editor v-model="text" label="Address" class="!h-[106px]" autofocus :invalid="!!result.problem" placeholder="https://example.com/search?q=shoes&page=2">
      <template #actions><CopyButton v-if="text" :value="text" /></template>
    </Editor>
    <InfoBanner v-if="result.problem" variant="destructive">{{ result.problem }} Write it as https://example.com/page.</InfoBanner>
    <NextSteps :steps="next" />
    <div class="grid items-start gap-5 lg:grid-cols-2">
      <div class="min-w-0">
        <p class="mb-1.5 flex h-6 items-center text-[13px] font-medium">Its parts</p>
        <CopyRows v-if="result.parts" :rows="result.parts.rows" label="The parts of the address" />
        <p v-else class="border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">The host, the port, the path and the rest appear here, decoded, each to copy.</p>
      </div>
      <div class="min-w-0">
        <div class="mb-1.5 flex h-6 items-center gap-2">
          <p class="flex-1 text-[13px] font-medium">Parameters <span v-if="result.parts" class="font-mono text-xs font-normal text-faint">{{ result.parts.query.length }}</span></p>
          <Button v-if="result.parts" variant="ghost" size="sm" class="h-6 gap-1.5 px-2 text-xs" @click="add"><Plus class="!size-3.5" /> Add one</Button>
        </div>
        <ul v-if="result.parts?.query.length" class="space-y-2 border bg-card p-3">
          <li v-for="(p, i) in result.parts.query" :key="i" class="flex gap-2">
            <Input :model-value="p.name" :aria-label="`Name ${i + 1}`" class="w-40 font-mono text-[13px]" @change="change(i, { name: ($event.target as HTMLInputElement).value })" />
            <Input :model-value="p.value" :aria-label="`Value ${i + 1}`" class="flex-1 font-mono text-[13px]" @change="change(i, { value: ($event.target as HTMLInputElement).value })" />
            <Button variant="ghost" size="icon" class="shrink-0 text-muted-foreground" :aria-label="`Remove ${p.name}`" :title="`Remove ${p.name}`" @click="change(i, null)"><X /></Button>
          </li>
        </ul>
        <p v-else class="border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">{{ result.parts ? "This address has none. Add one, and it goes in the address." : "What is after the ? appears here to be changed, and the address follows." }}</p>
      </div>
    </div>
  </div>
</template>
