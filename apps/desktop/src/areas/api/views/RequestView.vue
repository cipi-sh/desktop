<script setup lang="ts">
import { Braces, CodeXml, FolderInput, Send, X } from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Markdown from "@/components/markdown/Markdown.vue";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import EmptyState from "@/components/ui/EmptyState.vue";
import { isMac } from "@/lib/shortcuts/platform";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { fromCurl } from "../lib/bring";
import { METHODS, move, pair, titleOf, type Request } from "../lib/model";
import { pathNames, splitUrl } from "../lib/send";
import { closeTab, dialogs, openTab, query, tabs, unfold, wanted } from "../state";
import { built, useApi } from "../store";
import AfterForm from "../ui/AfterForm.vue";
import Answer from "../ui/Answer.vue";
import AuthForm from "../ui/AuthForm.vue";
import BodyForm from "../ui/BodyForm.vue";
import CodeDialog from "../ui/CodeDialog.vue";
import Dialogs from "../ui/Dialogs.vue";
import EnvironmentPicker from "../ui/EnvironmentPicker.vue";
import KeyValues from "../ui/KeyValues.vue";
import Method from "../ui/Method.vue";
import Reference from "../ui/Reference.vue";
import VarInput from "../ui/VarInput.vue";

/** One request: what it asks above, what came back below. Everything is saved
 *  as it is written. */
const api = useApi();
const route = useRoute();
const router = useRouter();

const id = computed(() => String(route.params.id ?? ""));
const request = computed(() => api.requestOf(id.value));
const collection = computed(() => api.collectionOf(id.value));
const scope = computed(() => api.scopeFor(id.value));
const inherited = computed(() => collection.value?.auth);
const known = computed(() => (request.value ? api.operationOf(request.value) : null));
const above = computed(() => [collection.value?.name, ...api.foldersOf(id.value).map((f) => f.name)].filter(Boolean).join(" / "));

const open = computed(() => tabs.value.map((t) => api.requestOf(t)).filter((r): r is Request => r !== null));
watch(
  () => [id.value, request.value !== null] as const,
  ([now, there]) => {
    if (!there) return;
    openTab(now);
    if (collection.value) [collection.value, ...api.foldersOf(now)].forEach((f) => unfold(f.id, true));
    // What the API says of this request, if it can be read now: it is no trouble if it cannot.
    const c = collection.value;
    if (request.value?.operation && c && !api.specs.has(c.id)) void api.readAgain(c).catch(() => undefined);
  },
  { immediate: true },
);
function close(gone: string): void {
  const next = closeTab(gone);
  // A request that was never written is not worth keeping.
  const r = api.requestOf(gone);
  if (r && !r.url && !r.name && api.workspace.loose.includes(r)) api.remove(gone);
  if (gone === id.value) void router.replace(next ? `/api/r/${next}` : "/api");
}

// ── the address ──
const address = ref<InstanceType<typeof VarInput> | null>(null);
function write(typed: string): void {
  const r = request.value;
  if (!r) return;
  const { url, query: table } = splitUrl(typed);
  r.url = url;
  if (table) {
    r.query = [...r.query.filter((q) => q.name && !table.some((t) => t.name === q.name)), ...table];
    section.value = "params";
  }
  const names = pathNames(url);
  if (names.join() !== r.path.map((p) => p.name).join()) r.path = names.map((n) => r.path.find((p) => p.name === n) ?? pair(n));
}
function paste(event: ClipboardEvent): void {
  const r = request.value;
  const text = event.clipboardData?.getData("text").trim() ?? "";
  if (!r || !/^(\$\s*)?curl(\.exe)?\s/.test(text)) return;
  event.preventDefault();
  const { request: given } = fromCurl(text);
  Object.assign(r, { method: given.method, url: given.url, query: given.query, headers: given.headers, auth: given.auth, body: given.body });
  section.value = given.body.type === "none" ? "params" : "body";
}
const methods = computed(() => (request.value && !METHODS.some((m) => m === request.value?.method) ? [...METHODS, request.value.method] : METHODS));

// ── its parts ──
const counts = (list: { on: boolean; name: string }[] | undefined): number | undefined => list?.filter((p) => p.on && p.name).length || undefined;
const SECTIONS = computed(() => {
  const r = request.value;
  return [
    { id: "params", label: "Parameters", count: (counts(r?.query) ?? 0) + (r?.path.length ?? 0) || undefined },
    { id: "auth", label: "Sign-in", dot: r?.auth.type !== "none" && (r?.auth.type !== "inherit" || (inherited.value?.type ?? "none") !== "none") },
    { id: "headers", label: "Headers", count: counts(r?.headers) },
    { id: "body", label: "Body", dot: r?.body.type !== "none" },
    { id: "after", label: "After", count: (r?.checks.length ?? 0) + (r?.captures.length ?? 0) || undefined },
    { id: "notes", label: known.value ? "Reference" : "Notes", dot: !known.value && !!r?.note },
  ];
});
const section = ref("params");
watch(
  () => [id.value, request.value !== null],
  () => {
    const r = request.value;
    section.value = r && r.body.type !== "none" ? "body" : "params";
    if (r && !r.url) void nextTick(() => address.value?.focus());
  },
  { immediate: true },
);

// ── sending ──
const answered = computed(() => api.answers.get(id.value) ?? null);
const busy = computed(() => api.waiting.has(id.value));
const send = (): void => void (busy.value ? api.stop(id.value) : api.send(id.value));
const host = computed(() => (request.value ? api.host(built(request.value).ask.url) : ""));
function trust(): void {
  api.trusted.add(host.value);
  send();
}
/** To where the value that lacks is written. */
function values(): void {
  const lacks = api.missing.get(id.value) ?? [];
  if (request.value?.path.some((p) => lacks.includes(p.name) && !p.value)) section.value = "params";
  else if (api.environment.value) dialogs.environments = true;
  else if (collection.value) void router.push(`/api/c/${collection.value.id}?tab=settings`);
  else dialogs.environments = true;
}
const coding = ref(false);
function keepIn(into: { id: string; items: Request[] | unknown[] }): void {
  move(api.workspace.loose, id.value, into.items as Request[], null);
  unfold(into.id, true);
}

// ── the height of the two halves ──
const SPLIT = "cipi.api.split";
const share = ref(Number(localStorage.getItem(SPLIT)) || 46);
const halves = ref<HTMLElement | null>(null);
function drag(event: PointerEvent): void {
  const box = halves.value?.getBoundingClientRect();
  if (!box) return;
  event.preventDefault();
  const moved = (e: PointerEvent): void => void (share.value = Math.min(80, Math.max(15, ((e.clientY - box.top) / box.height) * 100)));
  const end = (): void => {
    window.removeEventListener("pointermove", moved);
    localStorage.setItem(SPLIT, String(share.value));
  };
  window.addEventListener("pointermove", moved);
  window.addEventListener("pointerup", end, { once: true });
}
const chord = isMac() ? "⌘↵" : "Ctrl+Enter";
function onKey(event: KeyboardEvent): void {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.defaultPrevented) return;
  event.preventDefault();
  if (!busy.value) send();
}
let clear: () => void = () => {};
onMounted(() => {
  clear = registerViewActions({ find: () => ((query.value = ""), wanted.value++), create: () => void router.push(`/api/r/${api.addRequest(null).id}`) });
});
onBeforeUnmount(() => clear());
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" @keydown="onKey">
    <PageHeader :title="request ? titleOf(request) : 'API'">
      <template #actions>
        <EnvironmentPicker />
        <DropdownMenu v-if="request && !collection && api.workspace.collections.length">
          <DropdownMenuTrigger as-child><Button variant="outline" size="sm"><FolderInput />Keep in</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-56"><DropdownMenuItem v-for="c in api.workspace.collections" :key="c.id" @select="keepIn(c)"><Braces class="size-4" /><span class="truncate">{{ c.name }}</span></DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
        <Button v-if="request" variant="outline" size="sm" title="The same request as cURL, Laravel, JavaScript" @click="coding = true"><CodeXml />Code</Button>
      </template>
    </PageHeader>
    <div v-if="open.length > 1" role="tablist" aria-label="Open requests" class="scrollbar-slim flex h-9 shrink-0 items-stretch overflow-x-auto border-b bg-sidebar">
      <div v-for="r in open" :key="r.id" class="group flex max-w-56 shrink-0 items-center border-r" :class="r.id === id ? 'bg-background shadow-[inset_0_2px_0_hsl(var(--live))]' : 'hover:bg-secondary'" @auxclick.middle="close(r.id)">
        <button type="button" role="tab" :aria-selected="r.id === id" class="flex h-full min-w-0 items-center gap-1 pl-3 text-[12.5px]" :class="r.id === id ? 'font-medium' : 'text-muted-foreground'" @click="router.push(`/api/r/${r.id}`)"><Method :method="r.method" /><span class="truncate">{{ titleOf(r) }}</span></button>
        <button type="button" class="mx-1 grid size-5 shrink-0 place-items-center text-faint opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100" :class="r.id === id && 'opacity-100'" :aria-label="`Close ${titleOf(r)}`" @click="close(r.id)"><X class="size-3.5" /></button>
      </div>
    </div>
    <template v-if="request">
      <div class="shrink-0 px-5 pb-3 pt-4">
        <p v-if="above" class="mb-2 truncate text-[12.5px] text-faint"><button type="button" class="hover:text-foreground hover:underline" @click="collection && router.push(`/api/c/${collection.id}`)">{{ above }}</button></p>
        <div class="flex h-10 items-stretch border border-input bg-card focus-within:ring-1 focus-within:ring-ring">
          <select :value="request.method" class="select-arrow w-[104px] shrink-0 cursor-pointer appearance-none border-r bg-transparent pl-3 pr-7 font-mono text-[12.5px] font-bold focus-visible:outline-none" aria-label="Method" data-testid="method" @change="request.method = ($event.target as HTMLSelectElement).value"><option v-for="m in methods" :key="m">{{ m }}</option></select>
          <VarInput ref="address" class="flex-1" bare :model-value="request.url" :scope="scope" label="Address" placeholder="https://api.example.com/orders, or paste a curl command" data-testid="url" @update:model-value="write" @enter="send" @paste="paste" />
          <Button class="h-full min-w-24 rounded-none" :variant="busy ? 'outline' : 'default'" :disabled="!request.url.trim()" :title="chord" data-testid="send" @click="send"><component :is="busy ? X : Send" />{{ busy ? "Stop" : "Send" }}</Button>
        </div>
      </div>
      <div ref="halves" class="flex min-h-0 flex-1 flex-col">
        <div class="flex min-h-0 shrink-0 flex-col" :style="{ height: `${share}%` }">
          <div role="tablist" aria-label="Parts of the request" class="flex h-9 shrink-0 items-stretch gap-1 border-b px-3">
            <button v-for="s in SECTIONS" :key="s.id" type="button" role="tab" :aria-selected="section === s.id" :data-testid="`part-${s.id}`" class="border-b-2 border-transparent px-2 text-[13px] font-medium text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground" @click="section = s.id">{{ s.label }}<span v-if="s.count" class="ml-1 font-mono text-[11px] text-faint">{{ s.count }}</span><span v-else-if="s.dot" class="ml-1.5 inline-block size-1.5 bg-brand align-middle" aria-hidden="true" /></button>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
            <template v-if="section === 'params'">
              <div v-if="request.path.length" class="mb-4"><p class="mb-1.5 text-[13px] text-muted-foreground">In the path</p><KeyValues v-model="request.path" :scope="scope" what="part" fixed @enter="send" /></div>
              <p v-if="request.path.length" class="mb-1.5 text-[13px] text-muted-foreground">After the question mark</p>
              <KeyValues v-model="request.query" :scope="scope" what="parameter" @enter="send" />
            </template>
            <AuthForm v-else-if="section === 'auth'" v-model="request.auth" :scope="scope" :inherited="collection ? inherited : undefined" @enter="send" />
            <KeyValues v-else-if="section === 'headers'" v-model="request.headers" :scope="scope" what="header" @enter="send" />
            <BodyForm v-else-if="section === 'body'" v-model="request.body" :scope="scope" :method="request.method" @send="send" />
            <AfterForm v-else-if="section === 'after'" v-model:checks="request.checks" v-model:captures="request.captures" />
            <Reference v-else-if="known" :key="request.id" :spec="known.spec" :operation="known.operation" />
            <div v-else class="flex h-full gap-4">
              <textarea v-model="request.note" class="h-full min-h-24 flex-1 resize-none border bg-card p-3 text-[13.5px] leading-relaxed placeholder:text-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" placeholder="What this request is for. Markdown, if you like: it goes in the export too." aria-label="Notes" />
              <Markdown v-if="request.note" class="flex-1 overflow-y-auto" :text="request.note" />
            </div>
          </div>
        </div>
        <div role="separator" aria-orientation="horizontal" aria-label="Height of the answer" class="group -my-1 flex h-2 shrink-0 cursor-row-resize items-center" @pointerdown="drag" @dblclick="share = 46"><span class="h-px w-full bg-border group-hover:h-0.5 group-hover:bg-brand" /></div>
        <Answer class="flex-1 bg-card" :request="request" :answered="answered" :waiting="busy" :missing="api.missing.get(id) ?? []" :host="host" @trust="trust" @stop="api.stop(id)" @values="values"><template #empty>Press Send or {{ chord }}, and the answer is here.</template></Answer>
      </div>
      <CodeDialog v-if="coding" :request="request" @close="coding = false" />
    </template>
    <EmptyState v-else-if="api.ready.value" page title="This request is not here any more" description="It was removed."><Button variant="outline" @click="router.replace('/api')">Back to the API area</Button></EmptyState>
    <Dialogs />
  </div>
</template>
