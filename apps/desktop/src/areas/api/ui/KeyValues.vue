<script setup lang="ts">
import { File as FileIcon, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import { pickOpenFile } from "@/ipc/client";

import type { FormField } from "../lib/model";
import type { Scope } from "../lib/variables";
import VarInput from "./VarInput.vue";

/** Names and values, one a row. There is always an empty row at the end. With
 *  `fixed` the names are given and only their values are written. */
const props = defineProps<{ modelValue: FormField[]; scope: Scope; what: string; fixed?: boolean; files?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [FormField[]]; enter: [] }>();

const rows = computed<FormField[]>(() => (props.fixed ? props.modelValue : [...props.modelValue, { name: "", value: "", on: true }]));
const noted = computed(() => props.modelValue.some((p) => p.note));

function change(at: number, patch: Partial<FormField>): void {
  const next = rows.value.map((p, i) => (i === at ? { ...p, ...patch } : p));
  emit("update:modelValue", props.fixed || next[next.length - 1]?.name || next[next.length - 1]?.value ? next : next.slice(0, -1));
}
const drop = (at: number): void => emit("update:modelValue", props.modelValue.filter((_, i) => i !== at));
async function choose(at: number): Promise<void> {
  const path = await pickOpenFile();
  if (path) change(at, { value: path, file: true });
}
const nameOf = (path: string): string => path.split(/[/\\]/).pop() ?? path;
</script>

<template>
  <div class="border bg-card">
    <div v-for="(row, i) in rows" :key="i" class="group flex min-h-8 items-stretch border-b last:border-b-0" :class="!row.on && 'opacity-50'" data-testid="pair">
      <label v-if="!fixed" class="flex w-9 shrink-0 items-center justify-center"><input v-if="i < modelValue.length" type="checkbox" :checked="row.on" class="size-[15px] accent-[hsl(var(--brand))]" :aria-label="`Send ${row.name || what}`" @change="change(i, { on: ($event.target as HTMLInputElement).checked })" /></label>
      <span v-if="fixed" class="flex w-[30%] shrink-0 items-center truncate border-r px-2.5 font-mono text-[12.5px]">{{ row.name }}</span>
      <input v-else :value="row.name" class="w-[30%] shrink-0 border-r bg-transparent px-2.5 font-mono text-[12.5px] placeholder:text-faint focus-visible:outline-none" :placeholder="i === modelValue.length ? `Add a ${what}` : ''" :aria-label="`Name of the ${what}`" autocapitalize="off" spellcheck="false" @input="change(i, { name: ($event.target as HTMLInputElement).value })" />
      <button v-if="row.file" type="button" class="flex min-w-0 flex-1 items-center gap-2 px-2.5 text-left text-[12.5px] hover:bg-accent/60" :title="row.value" @click="choose(i)"><FileIcon class="size-3.5 shrink-0 text-faint" /><span class="truncate">{{ row.value ? nameOf(row.value) : "Choose a file" }}</span></button>
      <VarInput v-else class="flex-1" bare :model-value="row.value" :scope="scope" :label="`Value of ${row.name || `the ${what}`}`" @update:model-value="(value) => change(i, { value })" @enter="emit('enter')" />
      <span v-if="noted" class="flex w-[34%] shrink-0 items-center truncate border-l px-2.5 text-[12.5px] text-muted-foreground" :title="row.note"><span class="truncate">{{ row.note }}</span></span>
      <button v-if="files && i < modelValue.length" type="button" class="shrink-0 px-2 text-[12px] text-faint hover:text-foreground" :title="row.file ? 'Send a text instead' : 'Send a file instead'" @click="row.file ? change(i, { file: false, value: '' }) : choose(i)">{{ row.file ? "Text" : "File" }}</button>
      <button v-if="!fixed" type="button" class="flex w-8 shrink-0 items-center justify-center text-faint opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100" :class="i >= modelValue.length && 'invisible'" :aria-label="`Remove ${row.name || what}`" @click="drop(i)"><Trash2 class="size-3.5" /></button>
    </div>
  </div>
</template>
