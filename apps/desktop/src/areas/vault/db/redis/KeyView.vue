<script setup lang="ts">
import { Clock, Copy, KeyRound, Pencil, Plus, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";
import { cn, humaniseBytes } from "@/lib/utils";

import { redisEntry, type Cell, type KeyEdit, type KeyEntry } from "../api";
import { inputOf, isCut, shown } from "../grid";
import SqlEditor from "../SqlEditor.vue";
import type { Workspace } from "../workspace";
import EntryDialog from "./EntryDialog.vue";
import { changeKey, deleteKeys, lifetime, loadKey, nameOf, parseLifetime, redisSpace, sameName, scan } from "./store";

/** One key: what it holds in the shape of its type, how long it lives, and
 *  the changes to both. */
const props = defineProps<{ ws: Workspace }>();
const emit = defineEmits<{ create: [] }>();
const toast = useToast();

const space = computed(() => redisSpace(props.ws));
const entries = computed(() => space.value.entries);
const key = computed(() => entries.value?.key ?? null);
const readOnly = computed(() => props.ws.opened!.read_only);
const kind = computed(() => key.value?.kind ?? "");
const editable = computed(() => !readOnly.value && ["string", "hash", "list", "set", "zset", "stream", "ReJSON-RL", "json"].includes(kind.value));
const single = computed(() => ["string", "ReJSON-RL", "json"].includes(kind.value));

async function change(edit: KeyEdit, what: string, failed: string): Promise<boolean> {
  const name = space.value.selected;
  if (name === null) return false;
  const problem = await changeKey(props.ws, name, edit, what);
  if (problem) toast.error(failed, problem);
  return problem === null;
}

// The value of a string

const whole = ref<Cell | null>(null);
const loading = ref(false);
const text = ref("");
const saved = ref("");
const value = computed<Cell>(() => whole.value ?? entries.value?.entries[0]?.value ?? null);
const cut = computed(() => value.value !== null && isCut(value.value));
const binary = computed(() => typeof value.value === "object" && value.value !== null && "hex" in value.value);
const looksJson = computed(() => /^\s*[[{]/.test(saved.value) && pretty(saved.value) !== null);
watch(entries, () => (whole.value = null));
watch(
  value,
  (now) => {
    const next = typeof now === "string" ? now : now === null ? "" : shown(now);
    saved.value = next;
    text.value = next;
  },
  { immediate: true },
);
function pretty(source: string): string | null {
  if (/\d{16,}/.test(source)) return null;
  try {
    return JSON.stringify(JSON.parse(source), null, 2);
  } catch {
    return null;
  }
}
async function loadWhole(): Promise<void> {
  const name = space.value.selected;
  if (name === null) return;
  loading.value = true;
  try {
    const full = await redisEntry(props.ws.id, space.value.database, name, kind.value, null);
    if (sameName(name, space.value.selected)) whole.value = full;
  } catch (e) {
    toast.error("Couldn't read the value", (e as IpcError).message);
  } finally {
    loading.value = false;
  }
}
const dirty = computed(() => text.value !== saved.value);
async function saveText(): Promise<void> {
  if (!dirty.value) return;
  const next = kind.value === "string" ? ({ kind: "string", value: text.value } as const) : ({ kind: "json", value: text.value } as const);
  if (await change({ type: "put", value: next }, `The value of ${nameOf(space.value.selected)} is replaced.`, "Couldn't save the value")) toast.success("Saved the value");
}

// Entries

const editing = ref<{ entry: KeyEntry | null; value: Cell } | null>(null);
const columns = computed(() => {
  const k = kind.value;
  if (k === "hash") return { id: "Field", value: "Value" };
  if (k === "list") return { id: "Place", value: "Value" };
  if (k === "zset") return { id: "Score", value: "Member" };
  if (k === "stream") return { id: "Id", value: "Fields" };
  return { id: "", value: "Member" };
});
const idText = (e: KeyEntry): string => (kind.value === "zset" ? (e.score ?? "") : kind.value === "set" ? "" : shown(e.id));
const valueText = (e: KeyEntry): string =>
  kind.value === "stream" ? e.fields.map(([f, v]) => `${f}: ${shown(v)}`).join("  ") : kind.value === "zset" || kind.value === "set" ? shown(e.value ?? e.id) : shown(e.value);

async function openEntry(entry: KeyEntry): Promise<void> {
  if (kind.value === "stream") return;
  let full = entry.value ?? (entry.id as Cell);
  if (full !== null && isCut(full)) {
    try {
      full = await redisEntry(props.ws.id, space.value.database, space.value.selected!, kind.value, entry.id);
    } catch (e) {
      toast.error("Couldn't read the entry", (e as IpcError).message);
      return;
    }
  }
  editing.value = { entry, value: full };
}
async function removeEntry(entry: KeyEntry): Promise<void> {
  const before = kind.value === "list" ? inputOf(entry.value) : undefined;
  if (kind.value === "list" && before === undefined) {
    toast.error("Couldn't delete the entry", "It is too long to be sure it is still the same one. Use LREM in the console.");
    return;
  }
  await change(
    { type: "remove", ids: [entry.id], ...(before !== undefined ? { before } : {}) },
    `An entry of ${nameOf(space.value.selected)} is deleted.`,
    "Couldn't delete the entry",
  );
}

// Name and lifetime

const renaming = ref(false);
const newName = ref("");
const expiring = ref(false);
const newTtl = ref("");
const nameField = ref<HTMLInputElement | null>(null);
const ttlField = ref<HTMLInputElement | null>(null);
watch(
  () => JSON.stringify(space.value.selected),
  () => {
    renaming.value = false;
    expiring.value = false;
  },
);
function startRename(): void {
  newName.value = nameOf(space.value.selected);
  renaming.value = true;
  void nextTick(() => nameField.value?.select());
}
async function rename(): Promise<void> {
  const to = newName.value.trim();
  if (!to || to === nameOf(space.value.selected)) {
    renaming.value = false;
    return;
  }
  if (await change({ type: "rename", to }, `The key becomes ${to}.`, "Couldn't rename the key")) renaming.value = false;
}
function startExpire(): void {
  const ms = key.value?.ttl_ms ?? null;
  newTtl.value = ms === null ? "" : String(Math.round(ms / 1000));
  expiring.value = true;
  void nextTick(() => ttlField.value?.select());
}
const ttlProblem = computed(() => newTtl.value.trim() !== "" && parseLifetime(newTtl.value) === null);
async function expire(): Promise<void> {
  if (ttlProblem.value) return;
  const ttl_ms = newTtl.value.trim() ? parseLifetime(newTtl.value) : null;
  if (await change({ type: "expire", ttl_ms }, ttl_ms === null ? "The key will never expire." : `The key goes in ${lifetime(ttl_ms)}.`, "Couldn't change when it expires")) {
    expiring.value = false;
    void scan(props.ws);
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
function onWithin(event: Event): void {
  space.value.within = (event.target as HTMLInputElement).value;
  clearTimeout(timer);
  timer = setTimeout(() => void loadKey(props.ws), 250);
}
const mayFilter = computed(() => ["hash", "set", "zset"].includes(kind.value));
const TH = "h-8 border-b bg-background px-3 text-left font-sans text-[11.5px] font-medium text-muted-foreground";
</script>

<template>
  <EmptyState
    v-if="space.selected === null"
    page
    :icon="KeyRound"
    :title="space.scanned && !space.keys.length && !space.search && !space.kind ? 'No keys here' : 'Choose a key'"
    :description="space.scanned && !space.keys.length && !space.search && !space.kind ? 'This database is empty. A key appears here as soon as something writes one.' : 'Its value shows here, in the shape of its type.'"
  >
    <Button v-if="!readOnly" variant="outline" @click="emit('create')"><Plus /> New key</Button>
  </EmptyState>
  <div v-else class="flex h-full min-h-0 flex-col bg-card" data-testid="key-view">
    <div class="shrink-0 border-b px-5 pb-3 pt-4">
      <div class="flex min-h-8 items-start gap-2">
        <form v-if="renaming" class="flex min-w-0 flex-1 gap-2" @submit.prevent="rename">
          <input ref="nameField" v-model="newName" class="h-8 min-w-0 flex-1 border border-input bg-card px-2 font-mono text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-ring" aria-label="Name" spellcheck="false" @keydown.esc="renaming = false" />
          <Button type="submit" variant="outline" class="h-8 px-3 text-[13px]">Rename</Button>
        </form>
        <h3 v-else class="selectable min-w-0 flex-1 break-all pt-1 font-mono text-[15px] font-semibold leading-snug">{{ nameOf(space.selected) }}</h3>
        <span class="flex shrink-0 items-center">
          <Button variant="ghost" class="size-8 p-0" title="Refresh" aria-label="Refresh" @click="loadKey(ws)"><RefreshCw :class="space.loadingKey && 'animate-spin'" /></Button>
          <Button variant="ghost" class="size-8 p-0" title="Copy the name" aria-label="Copy the name" @click="copyWithToast(nameOf(space.selected), { title: 'Copied the name' })"><Copy /></Button>
          <template v-if="!readOnly && key">
            <Button variant="ghost" class="size-8 p-0" title="Rename" aria-label="Rename" @click="startRename"><Pencil /></Button>
            <Button variant="ghost" class="size-8 p-0 hover:text-destructive" title="Delete" aria-label="Delete the key" @click="deleteKeys(ws, [space.selected])"><Trash2 /></Button>
          </template>
        </span>
      </div>
      <div v-if="key && entries" class="mt-1.5 flex h-7 items-center gap-x-4 text-[12px] text-muted-foreground">
        <span class="font-mono text-foreground">{{ kind }}</span>
        <span v-if="!single" class="font-mono">{{ entries.length.toLocaleString("en-US") }} {{ entries.length === 1 ? "entry" : "entries" }}</span>
        <span v-else class="font-mono">{{ humaniseBytes(entries.length) }}</span>
        <span v-if="entries.memory !== null && !single" class="font-mono" title="Memory it takes">{{ humaniseBytes(entries.memory) }}</span>
        <span v-if="entries.encoding" class="font-mono text-faint max-lg:hidden" title="How the server keeps it">{{ entries.encoding }}</span>
        <form v-if="expiring" class="flex items-center gap-1.5" @submit.prevent="expire">
          <input
            ref="ttlField"
            v-model="newTtl"
            :class="cn('h-7 w-[130px] border border-input bg-card px-2 font-mono text-[12px] text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring', ttlProblem && 'border-destructive')"
            placeholder="never, 90, 2h, 7d"
            aria-label="Expires in"
            :aria-invalid="ttlProblem"
            @keydown.esc="expiring = false"
          />
          <Button type="submit" variant="outline" class="h-7 px-2.5 text-[12px]" :disabled="ttlProblem">Set</Button>
          <Button variant="ghost" class="h-7 px-2 text-[12px]" @click="expiring = false">Cancel</Button>
        </form>
        <button v-else type="button" class="flex items-center gap-1.5 hover:text-foreground disabled:pointer-events-none" :disabled="readOnly" :title="readOnly ? undefined : 'Change when it expires'" @click="startExpire">
          <span v-if="key.ttl_ms !== null" class="size-2 bg-warning" aria-hidden="true" /><Clock v-else class="size-3.5" />
          {{ key.ttl_ms === null ? "Never expires" : `Gone in ${lifetime(key.ttl_ms)}` }}
        </button>
      </div>
    </div>

    <AsyncState v-if="!entries" :loading="!space.keyError" :error="space.keyError" pad="py-16 px-6" @retry="loadKey(ws)" />
    <template v-else-if="single">
      <div class="min-h-0 flex-1">
        <SqlEditor v-model="text" language="json" :readonly="!editable || cut || binary" label="Value" @save="saveText" />
      </div>
      <div class="flex h-11 shrink-0 items-center gap-1.5 border-t bg-background px-3 text-[12px]">
        <template v-if="cut">
          <Button variant="outline" class="h-7 px-2.5 text-[12px]" :disabled="loading" @click="loadWhole"><Spinner v-if="loading" class="!size-3" /> Load all of it</Button>
          <span class="text-muted-foreground">Only the start is shown.</span>
        </template>
        <template v-else>
          <Button variant="ghost" class="h-7 px-2.5 text-[12px]" @click="copyWithToast(saved, { title: 'Copied the value' })"><Copy class="!size-3.5" /> Copy</Button>
          <Button v-if="looksJson" variant="ghost" class="h-7 px-2.5 text-[12px]" @click="text = pretty(text) ?? text">Format</Button>
          <span v-if="binary" class="text-muted-foreground">Binary data, in hexadecimal.</span>
        </template>
        <span class="ml-auto" />
        <template v-if="dirty">
          <Button variant="ghost" class="h-7 px-2.5 text-[12px]" @click="text = saved">Discard</Button>
          <Button class="h-7 px-3 text-[12px]" @click="saveText">Save the value</Button>
        </template>
      </div>
    </template>
    <template v-else>
      <div class="flex h-11 shrink-0 items-center gap-1.5 border-b px-3">
        <input
          v-if="mayFilter"
          :value="space.within"
          class="h-8 w-[260px] border border-input bg-card px-2.5 font-mono text-[12.5px] outline-none placeholder:font-sans placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring"
          :placeholder="kind === 'hash' ? 'Find fields' : 'Find members'"
          :aria-label="kind === 'hash' ? 'Find fields' : 'Find members'"
          spellcheck="false"
          @input="onWithin"
        />
        <Button v-if="editable" variant="ghost" class="ml-auto h-8 gap-1.5 px-2.5 text-[13px]" @click="editing = { entry: null, value: null }"><Plus /> Entry</Button>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <table class="w-full table-fixed border-collapse font-mono text-[12.5px]">
          <thead class="sticky top-0 z-10">
            <tr>
              <th v-if="columns.id" :class="[TH, kind === 'hash' ? 'w-[34%]' : kind === 'stream' ? 'w-[190px]' : 'w-[110px]']">{{ columns.id }}</th>
              <th :class="TH">{{ columns.value }}</th>
              <th :class="[TH, 'w-[84px]']"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(e, i) in entries.entries" :key="`${i}:${JSON.stringify(e.id)}`" class="group border-b border-border/60 hover:bg-background" @dblclick="editable && openEntry(e)">
              <td v-if="columns.id" class="truncate px-3 py-1.5 align-top text-muted-foreground" :title="idText(e)">{{ idText(e) }}</td>
              <td class="px-3 py-1.5 align-top"><span class="selectable line-clamp-3 break-all">{{ valueText(e) }}</span></td>
              <td class="px-2 py-1 align-top">
                <span class="flex justify-end opacity-0 focus-within:opacity-100 group-hover:opacity-100">
                  <button type="button" class="grid size-6 place-items-center text-muted-foreground hover:text-foreground" title="Copy" aria-label="Copy" @click="copyWithToast(valueText(e), { title: 'Copied the value' })"><Copy class="size-3.5" /></button>
                  <button v-if="editable && kind !== 'stream'" type="button" class="grid size-6 place-items-center text-muted-foreground hover:text-foreground" title="Edit" aria-label="Edit" @click="openEntry(e)"><Pencil class="size-3.5" /></button>
                  <button v-if="editable" type="button" class="grid size-6 place-items-center text-muted-foreground hover:text-destructive" title="Delete" aria-label="Delete" @click="removeEntry(e)"><Trash2 class="size-3.5" /></button>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!entries.entries.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">{{ space.within ? "Nothing matches." : "No entries." }}</p>
        <div v-if="entries.cursor !== null" class="px-3 py-3 text-center">
          <Button variant="outline" size="sm" :disabled="space.loadingKey" @click="loadKey(ws, true)"><Spinner v-if="space.loadingKey" class="!size-3.5" /> Load more</Button>
        </div>
      </div>
    </template>
    <EntryDialog
      v-if="editing"
      :kind="kind"
      :entry="editing.entry"
      :value="editing.value"
      :save="(edit, what) => changeKey(ws, space.selected!, edit, what)"
      :name="nameOf(space.selected)"
      @close="editing = null"
    />
  </div>
</template>
