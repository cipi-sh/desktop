<script setup lang="ts">
import { ArrowRight, ClipboardPaste, Plus, Signpost, Trash2 } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { count } from "../../../../lib/format";
import FormDialog from "../../../../ui/FormDialog.vue";
import Section from "../../../../ui/Section.vue";
import TextArea from "../../../../ui/TextArea.vue";
import { readRedirects, redirectProblem, type Redirect, type Source } from "./rules";

/** Old addresses and where they lead now. A whole migration fits: it can be pasted. */
const props = defineProps<{ redirects: readonly Redirect[] }>();
const emit = defineEmits<{ edit: [(source: Source) => void] }>();

const STATUS = [
  { value: "301", label: "301 for good" },
  { value: "302", label: "302 for now" },
  { value: "307", label: "307 for now, as sent" },
  { value: "308", label: "308 for good, as sent" },
];
const PAGE = 60;
const filter = ref("");
const shown = ref(PAGE);
const box = ref<HTMLElement | null>(null);
const rows = computed(() => {
  const wanted = filter.value.trim().toLowerCase();
  return props.redirects.map((redirect, i) => ({ redirect, i })).filter(({ redirect }) => !wanted || `${redirect.from} ${redirect.to}`.toLowerCase().includes(wanted));
});
const change = (run: (list: Redirect[]) => void): void => emit("edit", (source) => run((source.redirects ??= [])));
const set = (i: number, patch: Partial<Redirect>): void => change((list) => void Object.assign(list[i], patch));
async function add(): Promise<void> {
  filter.value = "";
  change((list) => void list.unshift({ from: "", to: "" }));
  await nextTick();
  box.value?.querySelector<HTMLInputElement>("input[aria-label=From]")?.focus();
}

const pasting = ref(false);
const pasted = ref("");
const read = computed(() => readRedirects(pasted.value));
function take(): void {
  const next = read.value.redirects;
  change((list) => {
    const kept = list.filter((old) => !next.some((r) => r.from === old.from));
    list.splice(0, list.length, ...next.filter((r, i) => next.findIndex((other) => other.from === r.from) === i), ...kept);
  });
  pasting.value = false;
  pasted.value = "";
}
</script>

<template>
  <Section title="Redirects" description="Answered by nginx before the app is asked. A folder ends in /*, and a * in the new address stands for the rest of the old one." :count="redirects.length" flush>
    <template #actions>
      <Input v-if="redirects.length > 10" v-model="filter" class="h-8 w-44 text-[13px]" placeholder="Filter" aria-label="Filter redirects" />
      <Button variant="ghost" size="sm" @click="pasting = true"><ClipboardPaste /> Paste a list</Button>
      <Button variant="outline" size="sm" @click="add"><Plus /> Add redirect</Button>
    </template>
    <EmptyState v-if="!redirects.length" :icon="Signpost" title="No redirect" description="When an address changes, its old one can lead to the new one. A whole list can be pasted at once." />
    <p v-else-if="!rows.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">No redirect has “{{ filter }}” in it.</p>
    <ul v-else ref="box" class="divide-y">
      <li v-for="{ redirect, i } in rows.slice(0, shown)" :key="i" class="px-5 py-2">
        <div class="flex items-center gap-2">
          <Input :model-value="redirect.from" class="h-8 min-w-0 flex-[2] font-mono text-[12.5px]" placeholder="/old-blog/*" aria-label="From" spellcheck="false" @update:model-value="set(i, { from: $event.trim() })" />
          <ArrowRight class="size-4 shrink-0 text-faint" aria-hidden="true" />
          <Input :model-value="redirect.to" class="h-8 min-w-0 flex-[3] font-mono text-[12.5px]" placeholder="/blog/* or https://blog.example.com/*" aria-label="To" spellcheck="false" @update:model-value="set(i, { to: $event.trim() })" />
          <Select :model-value="String(redirect.status ?? 301)" :options="STATUS" class="w-44 text-[13px]" aria-label="Status" @update:model-value="set(i, { status: Number($event) })" />
          <Button variant="ghost" size="icon" class="size-8 text-muted-foreground hover:text-destructive" :aria-label="`Remove the redirect of ${redirect.from || 'nothing yet'}`" @click="change((list) => void list.splice(i, 1))"><Trash2 /></Button>
        </div>
        <p v-if="(redirect.from || redirect.to) && redirectProblem(redirect, redirects)" class="mt-1 text-xs text-destructive" role="alert">{{ redirectProblem(redirect, redirects) }}</p>
      </li>
    </ul>
    <div v-if="rows.length > shown" class="border-t px-5 py-3"><Button variant="outline" size="sm" @click="shown += 200">Show more of {{ rows.length }}</Button></div>
  </Section>

  <FormDialog v-model:open="pasting" title="Paste a list of redirects" :action="read.redirects.length ? `Add ${count(read.redirects.length, 'redirect')}` : 'Add redirects'" width="lg" :disabled="!read.redirects.length || read.wrong.length > 0" @submit="take">
    <p class="text-[13px] leading-relaxed text-muted-foreground">One a line: the old address, the new one, and 302, 307 or 308 if it is not for good. An old address that is there already gets its new line.</p>
    <TextArea v-model="pasted" :rows="12" mono aria-label="Redirects" placeholder="/old-pricing  /pricing&#10;/blog-2019/*  /blog/*  308" />
    <p v-if="read.wrong.length" class="text-xs leading-relaxed text-destructive" role="alert">{{ count(read.wrong.length, "line") }} cannot be read, the first: <code class="font-mono">{{ read.wrong[0] }}</code></p>
  </FormDialog>
</template>
