<script setup lang="ts">
import { BadgeCheck, CircleAlert, Download, KeyRound, TriangleAlert } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import type { LanguageName } from "@/areas/site/code/languages";
import { bytes, millis } from "@/areas/toolbox/lib/words";
import CopyButton from "@/areas/toolbox/ui/CopyButton.vue";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { pickSaveFile } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { writeFile } from "../backend";
import { jsonOf } from "../lib/checks";
import type { Request } from "../lib/model";
import { shown, valueAt } from "../lib/values";
import type { Answered } from "../store";
import CodeField from "./CodeField.vue";

/** What came back: what it says, and whether it is what was expected. */
const props = defineProps<{ request: Request; answered: Answered | null; waiting: boolean; missing: string[]; host: string }>();
const emit = defineEmits<{ trust: []; stop: []; values: [] }>();

const exchange = computed(() => props.answered?.exchange ?? null);
const type = computed(() => exchange.value?.headers.find(([n]) => n.toLowerCase() === "content-type")?.[1].toLowerCase() ?? "");
const data = computed(() => (exchange.value && /json|^$/.test(type.value) ? jsonOf(exchange.value) : undefined));
const raw = ref(false);
const text = computed(() => {
  const e = exchange.value;
  if (!e) return "";
  // A very long answer is shown as it came: to lay it out would stop the window.
  return data.value !== undefined && !raw.value && e.body.length < 3_000_000 ? JSON.stringify(data.value, null, 2) : e.body;
});
const language = computed<LanguageName>(() => (data.value !== undefined ? "JSON" : /html/.test(type.value) ? "HTML" : /xml/.test(type.value) ? "XML" : /javascript/.test(type.value) ? "JavaScript" : "Text"));
const picture = computed(() => (exchange.value?.binary && /^image\//.test(type.value) ? `data:${type.value.split(";")[0]};base64,${exchange.value.binary}` : null));

const wrong = computed(() => (props.answered?.results.filter((r) => !r.ok).length ?? 0) + (props.answered?.lost.length ?? 0) + (props.answered?.departs.length ?? 0));
const TABS = computed(() => [
  { id: "body", label: "Body" },
  { id: "headers", label: "Headers", count: exchange.value?.headers.length },
  { id: "checks", label: "Checks", count: (props.answered?.results.length ?? 0) + (props.answered?.departs.length ?? 0), bad: wrong.value > 0 },
]);
const tab = ref("body");
watch(() => props.request.id, () => (tab.value = "body"));

const tone = computed(() => {
  const s = exchange.value?.status ?? 0;
  return s >= 500 || !s ? "bg-destructive/15 text-destructive" : s >= 400 ? "bg-warning/15 text-warning" : "bg-selected text-success";
});

// ── the value at the cursor ──
const path = ref<string | null>(null);
watch(exchange, () => (path.value = null));
const value = computed(() => (path.value ? valueAt(data.value, path.value) : undefined));
const plain = computed(() => value.value !== undefined && (value.value === null || typeof value.value !== "object"));
function check(): void {
  (props.request.checks as Request["checks"]).push({ kind: "value", at: path.value ?? "", how: "is", value: shown(value.value) });
  useToast().success(`${path.value} is checked from now on`);
}
function keep(): void {
  const last = path.value?.split(".").filter((p) => !/^\d+$/.test(p)).pop() ?? "value";
  (props.request.captures as Request["captures"]).push({ from: "value", at: path.value ?? "", into: last });
  useToast().success(`Kept as ${last}`, `The next requests can use {{${last}}}. It is filled each time this one is sent.`);
}
async function save(): Promise<void> {
  const e = exchange.value;
  if (!e) return;
  const given = e.headers.find(([n]) => n.toLowerCase() === "content-disposition")?.[1].match(/filename="?([^";]+)/)?.[1];
  const to = await pickSaveFile(given ?? (new URL(e.url).pathname.split("/").filter(Boolean).pop() || "answer") + (data.value !== undefined ? ".json" : ""));
  if (to && (await toastOnError("The file was not written", () => writeFile(to, e.binary ?? e.body, e.binary !== null)))) useToast().success("Saved", to);
}
</script>

<template>
  <section class="flex min-h-0 flex-col" aria-label="Answer">
    <div v-if="waiting" class="flex flex-1 flex-col items-center justify-center gap-3"><Spinner class="size-5" /><Button variant="outline" size="sm" @click="emit('stop')">Stop</Button></div>
    <div v-else-if="missing.length" class="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center" data-testid="missing">
      <TriangleAlert class="size-6 text-warning" aria-hidden="true" />
      <p class="max-w-md text-[13.5px]"><span class="font-medium">{{ missing.length === 1 ? "It lacks a value" : "It lacks some values" }}:</span> <span class="font-mono text-[12.5px]">{{ missing.join(", ") }}</span></p>
      <Button variant="outline" size="sm" @click="emit('values')">Write {{ missing.length === 1 ? "it" : "them" }}</Button>
    </div>
    <div v-else-if="answered?.error" class="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center" role="alert">
      <CircleAlert class="size-6 text-destructive" aria-hidden="true" />
      <p class="max-w-lg text-[13.5px]">{{ answered.error.message }}</p>
      <Button v-if="answered.error.code === 'certificate'" variant="outline" size="sm" @click="emit('trust')"><KeyRound />Trust {{ host }} until Cipi is closed</Button>
    </div>
    <p v-else-if="!exchange" class="flex flex-1 items-center justify-center text-[13.5px] text-muted-foreground"><slot name="empty" /></p>
    <template v-else>
      <div class="flex h-10 shrink-0 items-stretch gap-1 border-b pl-3 pr-2" role="tablist" aria-label="Parts of the answer">
        <button v-for="t in TABS" :key="t.id" type="button" role="tab" :aria-selected="tab === t.id" :data-testid="`answer-${t.id}`" class="border-b-2 border-transparent px-2 text-[13px] font-medium text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground" @click="tab = t.id">{{ t.label }}<span v-if="t.count" class="ml-1 font-mono text-[11px]" :class="t.bad ? 'font-bold text-destructive' : 'text-faint'">{{ t.count }}</span></button>
        <div class="ml-auto flex items-center gap-3 font-mono text-[12px] text-muted-foreground">
          <span class="px-1.5 py-0.5 font-semibold" :class="tone" data-testid="status">{{ exchange.status }} {{ exchange.reason }}</span>
          <span :title="`First byte after ${millis(exchange.timing.first_byte)}`">{{ millis(exchange.timing.total) }}</span>
          <span>{{ bytes(exchange.size) }}</span>
        </div>
      </div>
      <p v-if="exchange.cut" class="border-b bg-warning/10 px-4 py-1.5 text-[13px]">The answer is very long: only its beginning is here.</p>
      <div v-if="tab === 'body'" class="relative flex min-h-0 flex-1 flex-col">
        <div v-if="picture" class="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted p-6"><img :src="picture" alt="What came back" class="max-h-full max-w-full" /></div>
        <p v-else-if="!exchange.text" class="flex flex-1 items-center justify-center text-[13.5px] text-muted-foreground">{{ exchange.size ? "This is not text. Save it to open it with something else." : "The answer has no body." }}</p>
        <p v-else-if="!exchange.body" class="flex flex-1 items-center justify-center text-[13.5px] text-muted-foreground">The answer has no body.</p>
        <CodeField v-else class="flex-1" :model-value="text" :language="language" label="What came back" readonly @path="(p) => (path = p)" />
        <div class="flex h-9 shrink-0 items-center gap-1 border-t px-2">
          <template v-if="path">
            <span class="min-w-0 truncate px-1.5 font-mono text-[12px] text-muted-foreground" :title="path">{{ path }}</span>
            <CopyButton :value="plain ? shown(value) : JSON.stringify(value, null, 2)" label="Copy the value" />
            <template v-if="plain"><Button variant="ghost" size="sm" class="h-6 px-2" @click="check">Check it</Button><Button variant="ghost" size="sm" class="h-6 px-2" data-testid="keep-value" @click="keep">Keep it in a variable</Button></template>
          </template>
          <span class="flex-1" />
          <Button v-if="data !== undefined" variant="ghost" size="sm" class="h-6 px-2" :aria-pressed="raw" @click="raw = !raw">{{ raw ? "Lay it out" : "As it came" }}</Button>
          <CopyButton v-if="exchange.text && exchange.body" :value="text" />
          <Button v-if="exchange.size" variant="ghost" size="sm" class="h-6 gap-1.5 px-2" @click="save"><Download class="!size-3.5" />Save</Button>
        </div>
      </div>
      <dl v-else-if="tab === 'headers'" class="min-h-0 flex-1 overflow-y-auto">
        <div v-for="([n, v], i) in exchange.headers" :key="i" class="flex gap-4 border-b px-4 py-1.5 text-[12.5px]"><dt class="w-56 shrink-0 truncate font-mono text-muted-foreground">{{ n }}</dt><dd class="selectable min-w-0 flex-1 break-words font-mono">{{ v }}</dd></div>
        <p v-if="exchange.hops.length" class="px-4 py-2 text-[13px] text-muted-foreground">It was sent on {{ exchange.hops.length === 1 ? "once" : `${exchange.hops.length} times` }}, to {{ exchange.url }}</p>
      </dl>
      <div v-else class="min-h-0 flex-1 overflow-y-auto p-4">
        <ul v-if="answered?.results.length" class="divide-y border"><li v-for="(r, i) in answered.results" :key="i" class="flex items-center gap-3 px-3 py-2 text-[13px]"><component :is="r.ok ? BadgeCheck : CircleAlert" class="size-4 shrink-0" :class="r.ok ? 'text-success' : 'text-destructive'" /><span class="min-w-0 flex-1 truncate">{{ r.text }}</span><span v-if="!r.ok" class="max-w-[50%] truncate font-mono text-[12px] text-destructive">{{ r.found || "nothing" }}</span></li></ul>
        <div v-if="answered?.departs.length" class="mt-4 first:mt-0"><p class="mb-1.5 text-[13px] font-semibold">Not as the description of the API says</p><ul class="list-[square] space-y-1 pl-5 text-[13px]"><li v-for="d in answered.departs" :key="d">{{ d }}</li></ul></div>
        <p v-if="answered?.lost.length" class="mt-4 text-[13px] text-destructive first:mt-0">Not in the answer, and so not kept: {{ answered.lost.join(", ") }}.</p>
        <p v-if="answered?.set.length" class="mt-4 text-[13px] text-muted-foreground first:mt-0">Kept for the next requests: <span class="font-mono text-[12.5px]">{{ answered.set.join(", ") }}</span></p>
        <p v-if="!answered?.results.length && !answered?.departs.length && !answered?.lost.length" class="mt-4 text-[13px] text-muted-foreground first:mt-0">Nothing is checked yet. Put the cursor on a value of the body and choose “Check it”, or write the checks under “After”.</p>
      </div>
    </template>
  </section>
</template>
