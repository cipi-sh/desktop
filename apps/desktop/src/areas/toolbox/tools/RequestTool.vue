<script setup lang="ts">
import { ChevronRight, Clock, CornerDownRight, FileText, List } from "lucide-vue-next";
import { computed, ref } from "vue";

import Status, { type Tone } from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";

import { request, type Exchange } from "../api";
import { readCurl, toCurl, toPlain } from "../lib/curl";
import { readJson, toJson } from "../lib/data";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { recentOf, remember } from "../lib/recent";
import { countText } from "../lib/text";
import { useSites } from "../lib/useSites";
import { bytes, counted, errorText, millis } from "../lib/words";
import Awaiting from "../ui/Awaiting.vue";
import CopyButton from "../ui/CopyButton.vue";
import CopyRows from "../ui/CopyRows.vue";
import Editor from "../ui/Editor.vue";
import NextSteps, { type Step } from "../ui/NextSteps.vue";
import Output from "../ui/Output.vue";
import Progress from "../ui/Progress.vue";
import QuickPicks from "../ui/QuickPicks.vue";

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].map((value) => ({ value, label: value }));
const { sites, urlOf } = useSites();

const url = kept("request.url", "");
const method = kept("request.method", "GET");
const headers = kept("request.headers", "");
const body = kept("request.body", "");
const follow = kept("request.follow", true);
const answer = kept<Exchange | null>("request.answer", null);
const more = kept("request.more", false);
const tab = kept<string>("request.tab", "body");
/** What a curl command had and this cannot send. */
const left = kept<string[]>("request.left", []);
const recent = recentOf("request");
const problem = ref<string | null>(null);
const busy = ref(false);
let turn = 0;

const bodiless = computed(() => ["GET", "HEAD"].includes(method.value));
/** What is in the part that may be folded away. */
const written = computed(() => {
  const many = headers.value.split("\n").filter((l) => l.trim()).length;
  return [many ? counted(many, "header") : "", body.value && !bodiless.value ? bytes(countText(body.value).bytes) : ""].filter(Boolean).join(", ");
});
const tone = computed<Tone>(() => {
  const status = answer.value?.status ?? 0;
  return status >= 500 ? "bad" : status >= 400 ? "warn" : "ok";
});
/** JSON is shown tidy; the rest as it came. */
const json = computed(() => {
  const text = answer.value?.body ?? "";
  if (!/^\s*[[{]/.test(text) || answer.value?.cut) return null;
  try {
    return toJson(readJson(text), 2);
  } catch {
    return null;
  }
});
const tabs = computed(() => [
  { value: "body", label: json.value === null ? "Body" : "Body, JSON" },
  { value: "headers", label: "Headers", count: answer.value?.headers.length },
  ...(answer.value?.hops.length ? [{ value: "hops", label: "Redirects", count: answer.value.hops.length }] : []),
]);
/** The answer before may have had redirects, and this one not. */
const shown = computed(() => (tabs.value.some((t) => t.value === tab.value) ? tab.value : "body"));

function readHeaders(): [string, string][] {
  return headers.value.split("\n").filter((l) => l.trim()).map((line) => {
    const cut = line.indexOf(":");
    if (cut < 1) throw new Error(`"${line.trim()}" is not a header: write Name: value.`);
    return [line.slice(0, cut).trim(), line.slice(cut + 1).trim()];
  });
}

/** Fills the form from a curl command. False when it is not one. */
function fromCurl(text: string): boolean {
  if (!/^\s*(\$\s*)?curl\s/.test(text)) return false;
  try {
    const plain = toPlain(readCurl(text));
    url.value = plain.url;
    method.value = METHODS.some((m) => m.value === plain.method) ? plain.method : "GET";
    headers.value = plain.headers.map(([n, v]) => `${n}: ${v}`).join("\n");
    body.value = plain.body ?? "";
    left.value = plain.left;
    more.value = true;
    return true;
  } catch {
    // Then it is only text.
    return false;
  }
}

/** A curl command in the address fills the form. */
function typed(value: string): void {
  if (!fromCurl(value)) url.value = value;
}

/** The field keeps one line: a command on more lines would come in with its
 *  words stuck together, so it is read before it gets there. */
function pasted(event: ClipboardEvent): void {
  if (fromCurl(event.clipboardData?.getData("text/plain") ?? "")) event.preventDefault();
}

async function send(): Promise<void> {
  if (!url.value.trim()) return;
  const mine = ++turn;
  busy.value = true;
  problem.value = null;
  try {
    const asked = url.value.trim();
    const got = await request({ url: asked, method: method.value, headers: readHeaders(), body: bodiless.value ? null : body.value, follow: follow.value });
    if (mine !== turn) return;
    answer.value = got;
    if (method.value === "HEAD") tab.value = "headers";
    else if (tab.value === "headers" && got.body) tab.value = "body";
    remember("request", asked);
  } catch (error) {
    if (mine !== turn) return;
    answer.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) busy.value = false;
  }
}

function clear(): void {
  turn++;
  url.value = "";
  method.value = "GET";
  headers.value = "";
  body.value = "";
  left.value = [];
  answer.value = null;
  problem.value = null;
  busy.value = false;
}

function take(text: string): void {
  clear();
  typed(text.trim());
}

function example(): void {
  take("https://example.com/");
  headers.value = "Accept: text/html\nAccept-Language: en";
  more.value = true;
}

/** The form as it is, for a shell or for the tool that writes it in PHP. */
const command = computed(() => {
  try {
    const at = url.value.trim();
    return at ? toCurl({ url: at, method: method.value, headers: readHeaders(), body: bodiless.value ? null : body.value }) : "";
  } catch {
    return "";
  }
});
const token = computed(() => /^authorization:\s*(bearer\s+[\w-]+\.[\w-]+\.[\w-]*)/im.exec(headers.value)?.[1] ?? "");

const next = computed<Step[]>(() => [
  { tool: "curl", act: "Write it for Laravel", text: command.value },
  ...(json.value !== null ? [{ tool: "json", act: "Open the JSON", text: answer.value?.body ?? "" }] : []),
  ...(token.value ? [{ tool: "jwt", act: "Read its token", text: token.value }] : []),
  ...(answer.value?.certificate ? [{ tool: "certificate", act: "Check its certificate", text: answer.value.url }] : []),
]);

const WAITING = [
  { icon: FileText, title: "The answer", text: "Its status and its body, with JSON made tidy." },
  { icon: List, title: "The headers", text: "Each with its value, to copy." },
  { icon: CornerDownRight, title: "The redirects", text: "Every address on the way to the last one." },
  { icon: Clock, title: "The times", text: "The first byte, the whole answer, and how much came over the wire." },
];

useTool("request", {
  take,
  example,
  clear,
  empty: () => !url.value && !headers.value && !body.value && !answer.value && !problem.value,
  // Sending an order twice is not refreshing a page.
  again: () => void (bodiless.value && send()),
});
</script>

<template>
  <div class="space-y-5">
    <form class="space-y-3" @submit.prevent="send">
      <div class="flex gap-2">
        <Select v-model="method" :options="METHODS" aria-label="Method" class="h-9 w-28 bg-card font-mono text-[13px]" />
        <Input :model-value="url" placeholder="https://shop.test/api/orders, or a curl command" aria-label="Address" class="flex-1 bg-card font-mono text-[13px]" autofocus @update:model-value="typed" @paste="pasted" />
        <Button type="submit" :disabled="busy || !url.trim()">Send</Button>
      </div>
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
        <button type="button" class="flex h-7 items-center gap-1 hover:text-brand" :aria-expanded="more" @click="more = !more">
          <ChevronRight class="size-3.5 transition-transform" :class="more ? 'rotate-90' : ''" aria-hidden="true" /> Headers and body
          <span v-if="written" class="text-muted-foreground">{{ written }}</span>
        </button>
        <label class="flex items-center gap-2"><Switch v-model="follow" aria-label="Follow redirects" /> Follow redirects</label>
        <CopyButton v-if="command" label="Copy as curl" :value="command" class="ml-auto" />
      </div>
      <div v-if="more" class="grid gap-4 lg:grid-cols-2">
        <Editor v-model="headers" label="Headers, one on each line" class="h-40" :placeholder="'Accept: application/json\nAuthorization: Bearer …'" />
        <Editor v-if="!bodiless" v-model="body" label="Body" class="h-40" placeholder="{ }" />
        <p v-else class="self-stretch border border-dashed border-input px-3 py-2 text-[13px] text-muted-foreground lg:mt-[30px]">{{ method }} sends no body. Choose POST, PUT or PATCH to write one.</p>
      </div>
      <QuickPicks :recent="recent" :current="url" :sites="sites" @pick="(u) => (url = u)" @site="(s) => (url = urlOf(s))" />
    </form>
    <InfoBanner v-if="left.length" variant="warning">Left out of the curl command, because it cannot be sent from here: {{ left.join(", ") }}.</InfoBanner>
    <Progress v-if="busy" step="Waiting for the answer" />
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <div v-if="answer" class="space-y-4 transition-opacity" :class="busy ? 'opacity-50' : ''">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 border bg-card px-4 py-3 text-[13px]" data-testid="answer">
        <Status :tone="tone"><b class="text-[15px] font-semibold">{{ answer.status }} {{ answer.reason }}</b></Status>
        <span class="text-muted-foreground">{{ answer.version }}</span>
        <span class="text-muted-foreground">First byte {{ millis(answer.timing.first_byte) }}, all {{ millis(answer.timing.total) }}</span>
        <span class="text-muted-foreground">{{ bytes(answer.transferred) }}<template v-if="answer.size !== answer.transferred">, {{ bytes(answer.size) }} unpacked</template></span>
      </div>
      <NextSteps :steps="next" />
      <div class="flex items-center gap-3">
        <SegmentedControl v-model="tab" :options="tabs" size="md" variant="plain" aria-label="Part of the answer" />
        <CopyButton v-if="shown === 'body' && answer.text && answer.body" :value="json ?? answer.body" class="ml-auto" />
      </div>
      <template v-if="shown === 'body'">
        <Output v-if="answer.text" bare :value="json ?? answer.body" placeholder="The answer has no body." tall />
        <InfoBanner v-else>The body is not text: {{ bytes(answer.size) }}.</InfoBanner>
        <InfoBanner v-if="answer.cut" variant="warning">Only the first part of the body is here: it is very long.</InfoBanner>
      </template>
      <CopyRows v-else-if="shown === 'headers'" :rows="answer.headers.map(([label, value]) => ({ label, value }))" label="Headers of the answer" />
      <ol v-else class="divide-y border bg-card">
        <li v-for="(hop, i) in answer.hops" :key="i" class="flex gap-4 px-4 py-2.5 font-mono text-[12.5px]"><span class="text-muted-foreground">{{ hop.status }}</span><span class="selectable min-w-0 break-all">{{ hop.url }} → {{ hop.to }}</span></li>
      </ol>
    </div>
    <Awaiting v-else-if="!busy && !problem" title="Send a request to read" :items="WAITING" />
  </div>
</template>
