<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { count } from "../../../../lib/format";
import Remote from "../../../../ui/Remote.vue";
import { useActions, useServerData } from "../../../../useServer";
import { useApp } from "../../useApp";

/** The texts of one language: the ones visitors met without a translation first, then the ones that have it. */
const props = defineProps<{ language: string; from: string; collects: boolean; busy: boolean }>();
const emit = defineEmits<{ apply: [] }>();
const { path, data } = useApp();
const { run, isBusy } = useActions();

const key = data(`optimizer/tm/${props.language}`);
const missingKey = data(`optimizer/missing/${props.language}`);
const memory = useServerData<Record<string, string>>(key, async (api) => {
  const reply = await api.get<{ translations?: Record<string, string> }>(path("optimizer", "tm", props.language));
  return { ...reply.translations };
});
const missing = useServerData<string[]>(missingKey, async (api) => {
  if (!props.collects) return [];
  const reply = await api.get<{ missing?: { lang: string; text: string }[] }>(path("optimizer", "missing"), { query: { lang: props.language } });
  return (reply.missing ?? []).filter((row) => row.lang === props.language).map((row) => row.text);
});

/** What was typed and not saved; null takes a translation away. */
const typed = reactive<Record<string, string | null>>({});
const added = ref<string[]>([]);
const text = ref("");
const filter = ref("");
const saved = ref(false);
const met = computed(() => (missing.data.value ?? []).filter((t) => !(t in (memory.data.value ?? {}))));
const rows = computed(() => {
  const wanted = filter.value.trim().toLowerCase();
  const known = Object.entries(memory.data.value ?? {}).map(([source, target]) => ({ source, target, open: false }));
  const open = [...added.value, ...met.value.filter((t) => !added.value.includes(t))].map((source) => ({ source, target: "", open: true }));
  return [...open, ...known].filter((row) => !wanted || `${row.source} ${row.target}`.toLowerCase().includes(wanted));
});
const entries = computed(() => {
  const known = memory.data.value ?? {};
  return Object.fromEntries(Object.entries(typed).filter(([source, target]) => (target === null ? source in known : target.trim() !== "" && target.trim() !== known[source])));
});
const changed = computed(() => Object.keys(entries.value).length);
const saving = computed(() => isBusy(key));

function add(): void {
  const next = text.value.trim();
  if (next && !(next in (memory.data.value ?? {})) && !added.value.includes(next)) added.value.unshift(next);
  text.value = "";
}
async function save(): Promise<void> {
  const body = Object.fromEntries(Object.entries(entries.value).map(([source, target]) => [source, target === null ? null : target.trim()]));
  await run(key, (api) => api.put(path("optimizer", "tm", props.language), { entries: body }), {
    label: `Save the texts of /${props.language}/`,
    refresh: [key, missingKey, data("optimizer")],
    after: () => {
      for (const source of Object.keys(typed)) delete typed[source];
      added.value = [];
      saved.value = true;
    },
  });
}
const empty = (): Promise<boolean> =>
  run(missingKey, (api) => api.delete(path("optimizer", "missing")), {
    label: "Empty the list of texts to translate",
    done: "The list is empty",
    refresh: [missingKey],
    confirm: { title: "Empty the list of texts to translate?", body: "It is emptied for every language. A text that a visitor meets again is listed again. Translations stay.", action: "Empty the list" },
  });
</script>

<template>
  <Remote v-slot="{ data: known }" :from="memory" what="The texts" height="200px" bare>
    <div class="flex flex-wrap items-center gap-2 border-b px-5 py-3">
      <form class="flex min-w-56 flex-1 gap-2" @submit.prevent="add">
        <Input v-model="text" class="h-8 text-[13px]" placeholder="A text of the site, word for word" aria-label="A text of the site" />
        <Button type="submit" variant="outline" size="sm" :disabled="!text.trim()"><Plus /> Add</Button>
      </form>
      <Input v-if="Object.keys(known).length > 12" v-model="filter" class="h-8 w-40 text-[13px]" placeholder="Filter" aria-label="Filter texts" />
      <Button v-if="met.length" variant="ghost" size="sm" :disabled="isBusy(missingKey)" @click="empty">Forget untranslated</Button>
      <Button variant="outline" size="sm" :disabled="!changed || saving" @click="save"><Spinner v-if="saving" class="size-4" />{{ changed ? `Save ${count(changed, "text")}` : "Save texts" }}</Button>
    </div>
    <p v-if="saved && !changed" class="flex flex-wrap items-center gap-3 border-b bg-muted px-5 py-2.5 text-[13px]" role="status">
      <span class="flex-1">Saved. Visitors read them once the Optimizer is applied again.</span>
      <Button variant="outline" size="sm" :disabled="busy" @click="(emit('apply'), (saved = false))">Apply now</Button>
    </p>
    <p v-if="!rows.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">
      {{ filter ? `No text has “${filter}” in it.` : collects ? "Nothing here yet. Texts without a translation are listed as visitors meet them." : "Nothing here yet. Add a text, or let the Optimizer collect the ones that visitors meet." }}
    </p>
    <ul v-else class="divide-y">
      <li v-for="row in rows.slice(0, 200)" :key="row.source" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-3 px-5 py-1.5 text-[13px]">
        <span class="break-words" :class="typed[row.source] === null ? 'text-muted-foreground line-through' : ''">{{ row.source }}<span v-if="row.open" class="ml-2 text-xs text-warning">to translate</span></span>
        <span v-if="typed[row.source] === null" class="flex h-8 items-center text-muted-foreground">Will be removed</span>
        <Input v-else :model-value="typed[row.source] ?? row.target" class="h-8 text-[13px]" :aria-label="`${row.source} in ${language}`" :placeholder="`in ${language}`" @update:model-value="typed[row.source] = $event" @keydown.enter.prevent="changed && save()" />
        <Button v-if="!row.open && typed[row.source] !== null" variant="ghost" size="icon" class="size-8 text-muted-foreground hover:text-destructive" :aria-label="`Remove the translation of ${row.source}`" @click="typed[row.source] = null"><X /></Button>
        <button v-else-if="typed[row.source] === null" type="button" class="text-xs font-medium underline underline-offset-4" @click="delete typed[row.source]">Keep</button>
      </li>
    </ul>
    <p v-if="rows.length > 200" class="border-t px-5 py-3 text-xs text-muted-foreground">The first 200 of {{ rows.length }}. Filter to see the others.</p>
  </Remote>
</template>
