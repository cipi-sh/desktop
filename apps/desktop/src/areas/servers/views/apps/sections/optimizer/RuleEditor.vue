<script setup lang="ts">
import { Plus, X } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import Field from "../../../../ui/Field.vue";
import TagInput from "../../../../ui/TagInput.vue";
import TextArea from "../../../../ui/TextArea.vue";
import Pairs from "./Pairs.vue";
import { cleanRule, ELEMENT, globProblem, globsOf, HEAD_TAGS, idProblem, listOf, PARTS, readObject, type Part, type Replace, type Rule } from "./rules";

/** One rule: which pages, and what is done to them. Only the parts it uses are shown; the others are added. */
const props = defineProps<{ rule: Rule; ids: readonly string[] }>();
const emit = defineEmits<{ change: [Rule]; broken: [boolean] }>();

const VIEWS = [
  { value: "form", label: "Form" },
  { value: "json", label: "JSON" },
];
const CANONICAL = [
  { value: "no-query", label: "The page's own, without its query" },
  { value: "self", label: "The page's own address" },
  { value: "url", label: "Another address" },
  { value: "none", label: "Taken out of the page" },
];

const view = ref("form");
const text = ref("");
const problem = ref<string | null>(null);
watch(problem, (now) => emit("broken", now !== null));

const set = (patch: Partial<Rule>): void => emit("change", { ...props.rule, ...patch });
const without = (...keys: string[]): void => emit("change", Object.fromEntries(Object.entries(props.rule).filter(([key]) => !keys.includes(key))));

const has = (part: Part): boolean => props.rule[part] !== undefined || (part === "select" && ELEMENT.some((op) => op.key in props.rule));
const missing = computed(() => PARTS.filter((part) => !has(part.key)));
const removePart = (part: Part): void => without(part, ...(part === "select" ? ELEMENT.map((op) => op.key) : []));

const replaces = computed(() => listOf(props.rule.replace));
const setReplace = (i: number, patch: Partial<Replace>): void => set({ replace: replaces.value.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

const canonical = computed(() => (["self", "no-query", "none"].includes(String(props.rule.canonical)) ? String(props.rule.canonical) : "url"));
const operations = computed(() => ELEMENT.filter((op) => op.key in props.rule));
const others = computed(() => ELEMENT.filter((op) => !(op.key in props.rule)));
const start = (op: (typeof ELEMENT)[number]): unknown => (op.as === "pairs" ? {} : op.as === "none" ? true : "");

/** The rules inside are edited from the list, so the text leaves them out and keeps them. */
function show(next: string): void {
  if (next === "json") {
    text.value = JSON.stringify({ ...cleanRule(props.rule), rules: undefined }, null, 2);
    problem.value = null;
  } else if (problem.value) return;
  view.value = next;
}
function onText(next: string): void {
  text.value = next;
  const read = readObject<Rule>(next);
  problem.value = "problem" in read ? read.problem : null;
  if ("value" in read) emit("change", { ...read.value, ...(props.rule.rules ? { rules: props.rule.rules } : {}) });
}
</script>

<template>
  <div class="min-w-0">
    <div class="flex items-center gap-3 border-b px-5 py-2.5">
      <h4 class="min-w-0 flex-1 truncate font-mono text-[13px] font-medium">{{ rule.id || "New rule" }}</h4>
      <SegmentedControl :model-value="view" :options="VIEWS" variant="plain" size="sm" aria-label="How the rule is edited" @update:model-value="show" />
    </div>

    <div v-if="view === 'json'" class="p-5">
      <TextArea :model-value="text" :rows="18" mono aria-label="The rule as JSON" @update:model-value="onText" />
      <p v-if="problem" class="mt-2 text-xs leading-relaxed text-destructive" role="alert">Not taken over yet: {{ problem }}</p>
      <p v-else-if="rule.rules?.length" class="mt-2 text-xs text-muted-foreground">The rules inside it are not shown here, and are kept.</p>
    </div>

    <div v-else class="space-y-5 p-5">
      <div class="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Field v-slot="{ id, invalid }" label="Name" optional :error="idProblem(rule.id, ids)">
          <Input :id="id" :model-value="rule.id ?? ''" class="font-mono text-[12.5px]" placeholder="home" :aria-invalid="invalid" spellcheck="false" @update:model-value="set({ id: $event.trim() })" />
        </Field>
        <Field v-slot="{ id }" label="Why it is there" optional>
          <Input :id="id" :model-value="rule.note ?? ''" maxlength="500" @update:model-value="set({ note: $event })" />
        </Field>
      </div>
      <Field v-slot="{ id }" label="On these pages" hint="A * stands for anything, as in /products/*. None: every page the rule around it is about.">
        <TagInput :id="id" :model-value="listOf(rule.match)" label="On these pages" placeholder="/ or /products/*" :check="globProblem" @update:model-value="set({ match: globsOf($event) })" />
      </Field>
      <Field v-slot="{ id }" label="But not on" optional>
        <TagInput :id="id" :model-value="listOf(rule.not)" label="But not on" placeholder="/products/*/reviews" :check="globProblem" @update:model-value="set({ not: globsOf($event) })" />
      </Field>

      <fieldset v-for="part in PARTS.filter((p) => has(p.key))" :key="part.key" class="border-t pt-4">
        <legend class="float-left mb-2 flex w-full items-center text-[13px] font-semibold">
          <span class="flex-1">{{ part.label }}</span>
          <Button type="button" variant="ghost" size="icon" class="size-7 text-muted-foreground hover:text-destructive" :aria-label="`Remove: ${part.label}`" @click="removePart(part.key)"><X /></Button>
        </legend>
        <div class="clear-both">
          <template v-if="part.key === 'set'">
            <Pairs :model-value="rule.set ?? {}" name="Tag" placeholder="meta.description" :suggestions="HEAD_TAGS" add="Add a tag" removable @update:model-value="set({ set: $event })" />
            <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">In a value, <code class="font-mono">{title}</code>, <code class="font-mono">{h1}</code>, <code class="font-mono">{path}</code>, <code class="font-mono">{host}</code> and <code class="font-mono">{lang}</code> stand for those of the page.</p>
          </template>
          <div v-else-if="part.key === 'canonical'" class="space-y-2">
            <Select :model-value="canonical" :options="CANONICAL" class="h-9 w-full text-[13px]" aria-label="Canonical address" @update:model-value="set({ canonical: $event === 'url' ? 'https://' : $event })" />
            <Input v-if="canonical === 'url'" :model-value="String(rule.canonical ?? '')" class="font-mono text-[12.5px]" placeholder="https://example.com{path}" aria-label="The canonical address itself" spellcheck="false" @update:model-value="set({ canonical: $event.trim() })" />
          </div>
          <Pairs v-else-if="part.key === 'headers'" :model-value="rule.headers ?? {}" name="Header" placeholder="Cache-Control" add="Add a header" @update:model-value="set({ headers: $event })" />
          <TextArea v-else-if="part.key === 'head'" :model-value="rule.head ?? ''" :rows="3" mono aria-label="HTML in the head" placeholder="<link rel=&quot;preload&quot; href=&quot;/fonts/a.woff2&quot; as=&quot;font&quot; crossorigin>" @update:model-value="set({ head: $event })" />
          <div v-else-if="part.key === 'replace'" class="space-y-1.5">
            <div v-for="(row, i) in replaces" :key="i" class="flex items-center gap-1.5">
              <Input :model-value="row.text ?? ''" class="h-8 min-w-0 flex-1 text-[13px]" placeholder="Text of the page" aria-label="Text" @update:model-value="setReplace(i, { text: $event })" />
              <span class="text-xs text-muted-foreground">by</span>
              <Input :model-value="row.with ?? ''" class="h-8 min-w-0 flex-1 text-[13px]" placeholder="nothing" aria-label="Replaced by" @update:model-value="setReplace(i, { with: $event })" />
              <label class="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs" title="Upper and lower case are the same">
                <input type="checkbox" class="size-3.5 accent-[#84CC16]" :checked="row.case === false" @change="setReplace(i, { case: ($event.target as HTMLInputElement).checked ? false : undefined })" />Any case
              </label>
              <Button type="button" variant="ghost" size="icon" class="size-8 shrink-0 text-muted-foreground hover:text-destructive" :aria-label="`Remove the replacement of ${row.text || 'nothing yet'}`" @click="set({ replace: replaces.filter((_, j) => j !== i) })"><X /></Button>
            </div>
            <Button type="button" variant="ghost" size="sm" class="-ml-2 h-7 px-2" @click="set({ replace: [...replaces, { text: '', with: '' }] })"><Plus /> Add a text</Button>
          </div>
          <div v-else class="space-y-3">
            <Input :model-value="rule.select ?? ''" class="font-mono text-[12.5px]" placeholder="img.product, a[href^='http'], main > h1" aria-label="CSS selector" spellcheck="false" @update:model-value="set({ select: $event })" />
            <div v-for="op in operations" :key="op.key">
              <div class="mb-1 flex items-center">
                <span class="flex-1 text-[13px]">{{ op.label }}</span>
                <Button type="button" variant="ghost" size="icon" class="size-7 text-muted-foreground hover:text-destructive" :aria-label="`Remove: ${op.label}`" @click="without(op.key)"><X /></Button>
              </div>
              <Pairs v-if="op.as === 'pairs'" :model-value="(rule.attr as Record<string, string>) ?? {}" name="Attribute" placeholder="loading" add="Add an attribute" @update:model-value="set({ attr: $event })" />
              <Input v-else-if="op.as === 'line'" :model-value="String(rule[op.key] ?? '')" class="h-8 text-[13px]" :aria-label="op.label" @update:model-value="set({ [op.key]: $event })" />
              <TextArea v-else-if="op.as === 'code'" :model-value="String(rule[op.key] ?? '')" :rows="2" mono :aria-label="op.label" @update:model-value="set({ [op.key]: $event })" />
            </div>
            <Select v-if="others.length && !rule.remove" model-value="" :options="[{ value: '', label: operations.length ? 'And also…' : 'What to do with it…' }, ...others.map((op) => ({ value: op.key, label: op.label }))]" class="h-8 w-56 text-[13px]" aria-label="What to do with it" @update:model-value="(key) => set({ [key]: start(others.find((op) => op.key === key) ?? others[0]) })" />
          </div>
        </div>
      </fieldset>

      <div v-if="missing.length" :class="missing.length === PARTS.length ? 'border border-dashed p-5 text-center' : 'border-t pt-4'">
        <p v-if="missing.length === PARTS.length" class="mb-3 text-[13px] text-muted-foreground">{{ rule.rules?.length ? "It only says which pages the rules inside it are about." : "It does nothing yet. Choose what it changes on these pages." }}</p>
        <DropdownMenu>
          <DropdownMenuTrigger as-child><Button type="button" variant="outline" size="sm"><Plus /> Add a change</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem v-for="part in missing" :key="part.key" class="text-[13px]" @select="set({ [part.key]: part.start() })">{{ part.label }}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </div>
</template>
