<script setup lang="ts">
import { computed, ref } from "vue";

import CopyText from "@/areas/servers/ui/CopyText.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status, { type Tone } from "@/areas/servers/ui/Status.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";

import { request, type Exchange } from "../api";
import { readCurl } from "../lib/curl";
import { kept } from "../lib/kept";
import { bytes, errorText, millis } from "../lib/words";
import Output from "../ui/Output.vue";

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].map((value) => ({ value, label: value }));

const url = kept("request.url", "");
const method = kept("request.method", "GET");
const headers = kept("request.headers", "");
const body = kept("request.body", "");
const follow = kept("request.follow", true);
const answer = kept<Exchange | null>("request.answer", null);
const more = kept("request.more", false);
const problem = ref<string | null>(null);
const busy = ref(false);

const tone = computed<Tone>(() => {
  const status = answer.value?.status ?? 0;
  return status >= 500 ? "bad" : status >= 400 ? "warn" : "ok";
});
/** JSON is shown tidy; the rest as it came. */
const shown = computed(() => {
  const text = answer.value?.body ?? "";
  if (!/^\s*[[{]/.test(text) || answer.value?.cut) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
});

function readHeaders(): [string, string][] {
  return headers.value.split("\n").filter((l) => l.trim()).map((line) => {
    const cut = line.indexOf(":");
    if (cut < 1) throw new Error(`"${line.trim()}" is not a header: write Name: value.`);
    return [line.slice(0, cut).trim(), line.slice(cut + 1).trim()];
  });
}

/** A curl command pasted in the address fills the form. */
function typed(value: string): void {
  if (/^\s*curl\s/.test(value)) {
    try {
      const curl = readCurl(value);
      url.value = curl.url;
      method.value = METHODS.some((m) => m.value === curl.method) ? curl.method : "GET";
      headers.value = curl.headers.map(([n, v]) => `${n}: ${v}`).join("\n");
      body.value = curl.body ?? "";
      if (curl.body !== null && !curl.headers.some(([n]) => n.toLowerCase() === "content-type")) headers.value += `${headers.value ? "\n" : ""}Content-Type: application/x-www-form-urlencoded`;
      more.value = true;
      return;
    } catch {
      // Then it is only text.
    }
  }
  url.value = value;
}

async function send(): Promise<void> {
  if (!url.value.trim()) return;
  busy.value = true;
  problem.value = null;
  try {
    answer.value = await request({ url: url.value, method: method.value, headers: readHeaders(), body: ["GET", "HEAD"].includes(method.value) ? null : body.value, follow: follow.value });
  } catch (error) {
    answer.value = null;
    problem.value = errorText(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <form class="space-y-4" @submit.prevent="send">
      <div class="flex gap-2">
        <Select v-model="method" :options="METHODS" aria-label="Method" class="h-9 w-28 font-mono text-[13px]" />
        <Input :model-value="url" placeholder="https://shop.test/api/orders, or a curl command" aria-label="Address" class="flex-1 bg-card font-mono text-[13px]" autofocus @update:model-value="typed" />
        <Button type="submit" :disabled="busy || !url.trim()"><Spinner v-if="busy" class="size-4" /> Send</Button>
      </div>
      <div class="flex items-center gap-5 text-[13px]">
        <button type="button" class="text-brand hover:underline" :aria-expanded="more" @click="more = !more">{{ more ? "Hide" : "Headers and body" }}</button>
        <label class="flex items-center gap-2"><Switch v-model="follow" aria-label="Follow redirects" /> Follow redirects</label>
      </div>
      <div v-if="more" class="grid gap-4 lg:grid-cols-2">
        <Field v-slot="{ id }" label="Headers" hint="One on each line."><TextArea :id="id" class="bg-card" v-model="headers" mono :rows="6" :placeholder="'Accept: application/json\nAuthorization: Bearer …'" /></Field>
        <Field v-slot="{ id }" label="Body" :hint="['GET', 'HEAD'].includes(method) ? `${method} sends no body.` : undefined"><TextArea :id="id" class="bg-card" v-model="body" mono :rows="6" :disabled="['GET', 'HEAD'].includes(method)" placeholder="{ }" /></Field>
      </div>
    </form>
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <template v-if="answer">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px]" data-testid="answer">
        <Status :tone="tone"><b class="font-semibold">{{ answer.status }} {{ answer.reason }}</b></Status>
        <span class="text-muted-foreground">{{ answer.version }}</span>
        <span class="text-muted-foreground">First byte {{ millis(answer.timing.first_byte) }}, all {{ millis(answer.timing.total) }}</span>
        <span class="text-muted-foreground">{{ bytes(answer.transferred) }}<template v-if="answer.size !== answer.transferred">, {{ bytes(answer.size) }} unpacked</template></span>
      </div>
      <Section v-if="answer.hops.length" title="Redirects" flush>
        <ol class="divide-y">
          <li v-for="(hop, i) in answer.hops" :key="i" class="flex gap-4 px-5 py-2 font-mono text-[12.5px]"><span class="text-muted-foreground">{{ hop.status }}</span><span class="selectable min-w-0 break-all">{{ hop.url }} → {{ hop.to }}</span></li>
        </ol>
      </Section>
      <Section title="Headers" :count="answer.headers.length" flush>
        <dl class="divide-y">
          <div v-for="([name, value], i) in answer.headers" :key="i" class="flex gap-4 px-5 py-1.5 text-[12.5px]">
            <dt class="w-56 shrink-0 break-all font-mono text-muted-foreground">{{ name }}</dt>
            <dd class="min-w-0 flex-1"><CopyText :value="value" :label="name" /></dd>
          </div>
        </dl>
      </Section>
      <Output v-if="answer.text" label="Body" :value="shown" placeholder="It is empty." tall />
      <InfoBanner v-else>The body is not text: {{ bytes(answer.size) }}.</InfoBanner>
      <InfoBanner v-if="answer.cut" variant="warning">Only the first part of the body is here: it is very long.</InfoBanner>
    </template>
  </div>
</template>
