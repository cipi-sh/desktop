<script setup lang="ts">
import { Plus, Trash2 } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import type { Capture, Check, CheckKind } from "../lib/model";

/** What is looked at in the answer, and what is taken from it. */
const props = defineProps<{ checks: Check[]; captures: Capture[] }>();
const emit = defineEmits<{ "update:checks": [Check[]]; "update:captures": [Capture[]] }>();

const KINDS: { value: CheckKind; label: string }[] = [{ value: "status", label: "Status" }, { value: "value", label: "Value" }, { value: "header", label: "Header" }, { value: "time", label: "Time, in ms" }, { value: "text", label: "Body" }];
const HOW: Record<CheckKind, { value: Check["how"]; label: string }[]> = {
  status: [{ value: "is", label: "is" }, { value: "not", label: "is not" }],
  time: [{ value: "below", label: "is below" }],
  header: [{ value: "exists", label: "is there" }, { value: "missing", label: "is not there" }, { value: "is", label: "is" }, { value: "has", label: "contains" }],
  value: [{ value: "is", label: "is" }, { value: "not", label: "is not" }, { value: "exists", label: "is there" }, { value: "missing", label: "is not there" }, { value: "has", label: "contains" }, { value: "above", label: "is above" }, { value: "below", label: "is below" }],
  text: [{ value: "has", label: "contains" }],
};
const FIRST: Record<CheckKind, Check> = {
  status: { kind: "status", at: "", how: "is", value: "200" }, time: { kind: "time", at: "", how: "below", value: "500" }, header: { kind: "header", at: "", how: "exists", value: "" }, value: { kind: "value", at: "", how: "is", value: "" },
  text: { kind: "text", at: "", how: "has", value: "" },
};
const check = (at: number, patch: Partial<Check>): void => emit("update:checks", props.checks.map((c, i) => (i === at ? { ...c, ...patch } : c)));
const capture = (at: number, patch: Partial<Capture>): void => emit("update:captures", props.captures.map((c, i) => (i === at ? { ...c, ...patch } : c)));
const field = "h-8 font-mono text-[12.5px]";
</script>

<template>
  <div class="flex flex-col gap-6">
    <section>
      <div class="mb-2 flex items-center gap-3"><div class="flex-1"><h3 class="text-[13.5px] font-semibold">What the answer has to be</h3><p class="text-[13px] text-muted-foreground">Looked at each time, and when the whole collection is run.</p></div><Button variant="outline" size="sm" data-testid="add-check" @click="emit('update:checks', [...checks, { ...FIRST[checks.some((c) => c.kind === 'status') ? 'value' : 'status'] }])"><Plus />Add</Button></div>
      <div v-for="(c, i) in checks" :key="i" class="mb-2 flex items-center gap-2" data-testid="check">
        <Select :model-value="c.kind" :options="KINDS" class="w-32 text-[13px]" aria-label="What is looked at" @update:model-value="(kind) => emit('update:checks', checks.map((o, n) => (n === i ? { ...FIRST[kind] } : o)))" />
        <Input v-if="c.kind === 'header' || c.kind === 'value'" :model-value="c.at" :class="field" :placeholder="c.kind === 'header' ? 'X-Header' : 'data.0.id'" :aria-label="c.kind === 'header' ? 'Name of the header' : 'Path of the value'" spellcheck="false" @update:model-value="(at) => check(i, { at })" />
        <Select :model-value="c.how" :options="HOW[c.kind]" class="w-36 text-[13px]" aria-label="How it has to be" @update:model-value="(how) => check(i, { how })" />
        <Input v-if="c.how !== 'exists' && c.how !== 'missing'" :model-value="c.value" :class="field" :placeholder="c.kind === 'status' ? '200, 201 or 2xx' : ''" aria-label="Value" spellcheck="false" @update:model-value="(value) => check(i, { value })" />
        <span v-else class="flex-1" />
        <Button variant="ghost" size="icon" class="size-8 shrink-0 text-faint" aria-label="Remove this check" @click="emit('update:checks', checks.filter((_, n) => n !== i))"><Trash2 /></Button>
      </div>
    </section>
    <section>
      <div class="mb-2 flex items-center gap-3"><div class="flex-1"><h3 class="text-[13.5px] font-semibold">What is kept for the next requests</h3><p class="text-[13px] text-muted-foreground">A token from the sign-in, the id of what was just made: it goes into a variable.</p></div><Button variant="outline" size="sm" data-testid="add-capture" @click="emit('update:captures', [...captures, { from: 'value', at: '', into: '' }])"><Plus />Add</Button></div>
      <div v-for="(c, i) in captures" :key="i" class="mb-2 flex items-center gap-2">
        <Select :model-value="c.from" :options="[{ value: 'value', label: 'Value' }, { value: 'header', label: 'Header' }]" class="w-32 text-[13px]" aria-label="Taken from" @update:model-value="(from) => capture(i, { from })" />
        <Input :model-value="c.at" :class="field" :placeholder="c.from === 'value' ? 'data.token' : 'X-Header'" aria-label="Where it is" spellcheck="false" @update:model-value="(at) => capture(i, { at })" />
        <span class="shrink-0 text-[13px] text-muted-foreground">goes into</span>
        <Input :model-value="c.into" :class="field" placeholder="token" aria-label="Variable" spellcheck="false" @update:model-value="(into) => capture(i, { into })" />
        <Button variant="ghost" size="icon" class="size-8 shrink-0 text-faint" aria-label="Remove this" @click="emit('update:captures', captures.filter((_, n) => n !== i))"><Trash2 /></Button>
      </div>
    </section>
  </div>
</template>
