<script setup lang="ts">
import { Lock, LockOpen, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import { seemsSecret } from "../lib/checks";
import type { Variable } from "../lib/model";

/** The variables of a collection or of an environment. A secret one is kept
 *  in the computer's secret store, and never exported. */
const props = defineProps<{ modelValue: Variable[] }>();
const emit = defineEmits<{ "update:modelValue": [Variable[]] }>();
const rows = computed<Variable[]>(() => [...props.modelValue, { name: "", value: "", secret: false }]);
function change(at: number, patch: Partial<Variable>): void {
  const next = rows.value.map((v, i) => (i === at ? { ...v, ...patch } : v));
  const row = next[at];
  if (row && patch.name !== undefined && at === props.modelValue.length) row.secret = seemsSecret(row.name);
  emit("update:modelValue", next[next.length - 1]?.name || next[next.length - 1]?.value ? next : next.slice(0, -1));
}
/** A name is settled when it is left: `access_to` is no secret yet. */
function settle(at: number): void {
  const row = props.modelValue[at];
  if (row && !row.secret && !row.value && seemsSecret(row.name)) change(at, { secret: true });
}
</script>

<template>
  <div class="border bg-card">
    <div v-for="(v, i) in rows" :key="i" class="group flex h-8 items-stretch border-b last:border-b-0" data-testid="variable">
      <input :value="v.name" class="w-[36%] shrink-0 border-r bg-transparent px-2.5 font-mono text-[12.5px] placeholder:text-faint focus-visible:outline-none" :placeholder="i === modelValue.length ? 'Add a variable' : ''" aria-label="Name of the variable" autocapitalize="off" spellcheck="false" @input="change(i, { name: ($event.target as HTMLInputElement).value.replace(/[{}\s]/g, '') })" @blur="settle(i)" />
      <input :value="v.value" :type="v.secret ? 'password' : 'text'" class="min-w-0 flex-1 bg-transparent px-2.5 font-mono text-[12.5px] focus-visible:outline-none" :aria-label="`Value of ${v.name || 'the variable'}`" autocomplete="off" spellcheck="false" @input="change(i, { value: ($event.target as HTMLInputElement).value })" />
      <template v-if="i < modelValue.length">
        <button type="button" class="w-8 shrink-0 hover:text-foreground" :class="v.secret ? 'text-brand' : 'text-faint'" :aria-pressed="v.secret" :aria-label="`${v.name} is a secret`" :title="v.secret ? 'A secret: kept in the secret store of this computer, never exported' : 'Not a secret: it is exported with the collection'" @click="change(i, { secret: !v.secret })"><component :is="v.secret ? Lock : LockOpen" class="mx-auto size-3.5" /></button>
        <button type="button" class="w-8 shrink-0 text-faint opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100" :aria-label="`Remove ${v.name}`" @click="emit('update:modelValue', modelValue.filter((_, n) => n !== i))"><Trash2 class="mx-auto size-3.5" /></button>
      </template>
    </div>
  </div>
</template>
