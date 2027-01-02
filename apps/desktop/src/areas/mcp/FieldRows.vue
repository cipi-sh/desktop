<script setup lang="ts">
import { Lock, LockOpen, Plus, X } from "lucide-vue-next";

import type { Field } from "./api";

/** The variables of a command, or the headers of an address. What is secret is
 *  written once and never shown again. */
const fields = defineModel<Field[]>({ required: true });
defineProps<{ kind: "command" | "address"; given?: readonly string[]; fixed?: boolean }>();

const CELL = "h-9 min-w-0 border border-input bg-card px-3 font-mono text-[12.5px] outline-none focus:border-brand";
const set = (at: number, more: Partial<Field>): void => void (fields.value = fields.value.map((f, i) => (i === at ? { ...f, ...more } : f)));
const add = (): void => void (fields.value = [...fields.value, { name: "", value: "", secret: true }]);
const remove = (at: number): void => void (fields.value = fields.value.filter((_, i) => i !== at));
</script>

<template>
  <div class="space-y-2">
    <template v-for="(f, i) in fields" :key="i">
      <label v-if="fixed || f.label" class="block">
        <span class="mb-1 block text-[13px] font-medium">{{ f.label ?? f.name }}<span v-if="f.optional" class="font-normal text-faint"> (optional)</span></span>
        <input :value="f.value" :class="[CELL, 'w-full']" :type="f.secret ? 'password' : 'text'" autocomplete="off" spellcheck="false" :placeholder="given?.includes(f.name) ? 'Given already. Write another to change it' : f.name" :aria-label="f.label ?? f.name" @input="set(i, { value: ($event.target as HTMLInputElement).value })" />
        <span v-if="f.hint" class="mt-1 block text-xs text-muted-foreground">{{ f.hint }}</span>
      </label>
      <div v-else class="flex gap-2">
        <input :value="f.name" :class="[CELL, 'w-[38%]']" spellcheck="false" :placeholder="kind === 'command' ? 'API_KEY' : 'Authorization'" :aria-label="kind === 'command' ? 'Variable' : 'Header'" @input="set(i, { name: ($event.target as HTMLInputElement).value })" />
        <input :value="f.value" :class="[CELL, 'flex-1']" :type="f.secret ? 'password' : 'text'" autocomplete="off" spellcheck="false" :placeholder="given?.includes(f.name) ? 'Given already' : 'Value'" :aria-label="`Value of ${f.name || 'it'}`" @input="set(i, { value: ($event.target as HTMLInputElement).value })" />
        <button type="button" class="grid size-9 shrink-0 place-items-center border text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:text-brand" :aria-pressed="f.secret" :aria-label="`${f.name || 'It'} is secret`" :title="f.secret ? 'Secret: kept in the keychain, and not shown again' : 'Not secret: shown as it is'" @click="set(i, { secret: !f.secret })"><Lock v-if="f.secret" class="size-3.5" /><LockOpen v-else class="size-3.5" /></button>
        <button type="button" class="grid size-9 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-destructive" :aria-label="`Remove ${f.name || 'it'}`" title="Remove" @click="remove(i)"><X class="size-4" /></button>
      </div>
    </template>
    <button v-if="!fixed" type="button" class="flex items-center gap-1.5 text-[13px] font-medium text-brand hover:underline" @click="add"><Plus class="size-3.5" />{{ kind === "command" ? "Add a variable" : "Add a header" }}</button>
  </div>
</template>
