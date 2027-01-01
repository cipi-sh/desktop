<script setup lang="ts">
import { computed } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import { SQUARE } from "@/areas/servers/ui/Status.vue";
import Input from "@/components/ui/Input.vue";

import { advice, letters, octal, readMode, specialOf, type Mode } from "../lib/chmod";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import CopyRows from "../ui/CopyRows.vue";

const WHO = ["Owner", "Group", "Others"] as const;
const WHAT = [{ bit: 4, label: "Read" }, { bit: 2, label: "Write" }, { bit: 1, label: "Execute, or enter" }] as const;
const USUAL = [{ mode: "755", for: "folders" }, { mode: "644", for: "files" }, { mode: "600", for: ".env and keys" }, { mode: "775", for: "storage, with a group" }];

const text = kept("chmod.text", "755");
const mode = computed(() => readMode(text.value));
const special = computed(() => (mode.value ? specialOf(mode.value) : null));
const rows = computed(() =>
  mode.value
    ? [
        { label: "Digits", value: octal(mode.value) },
        { label: "Letters", hint: "As ls -l shows them", value: letters(mode.value) },
        { label: "Command", hint: "Add the path", value: `chmod ${octal(mode.value)} ` },
      ]
    : [],
);

function toggle(who: number, bit: number): void {
  if (!mode.value) return;
  const digits = [...mode.value.digits] as Mode["digits"];
  digits[who as 0 | 1 | 2] ^= bit;
  text.value = octal({ ...mode.value, digits });
}

useTool("chmod", { take: (given) => void (text.value = given.trim().split("\n")[0]!) });
</script>

<template>
  <div class="grid items-start gap-x-5 gap-y-5 lg:grid-cols-2">
    <div class="min-w-0 space-y-4">
      <Field v-slot="{ id }" label="Permissions" :error="mode ? null : 'Three digits from 0 to 7, or the letters of ls: rwxr-xr-x.'"><Input :id="id" v-model="text" class="h-11 bg-card font-mono text-[15px]" placeholder="755, or rwxr-xr-x" autofocus /></Field>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Usual ones">
        <button v-for="u in USUAL" :key="u.mode" type="button" class="flex h-7 items-center gap-1.5 border px-2.5 text-[12.5px] transition-colors hover:border-brand/60 hover:bg-selected" :class="mode && octal(mode) === u.mode ? 'border-brand/60 bg-selected' : 'bg-card'" @click="text = u.mode"><span class="font-mono">{{ u.mode }}</span><span class="text-muted-foreground">{{ u.for }}</span></button>
      </div>
      <table class="w-full border bg-card text-left text-[13px]" :class="mode ? '' : 'opacity-50'">
        <thead><tr class="border-b"><th class="px-5 py-2 font-medium text-muted-foreground"><span class="sr-only">Who</span></th><th v-for="w in WHAT" :key="w.bit" class="px-4 py-2 font-medium text-muted-foreground">{{ w.label }}</th></tr></thead>
        <tbody>
          <tr v-for="(who, i) in WHO" :key="who" class="border-b last:border-b-0">
            <th class="px-5 py-0 font-medium">{{ who }}</th>
            <td v-for="w in WHAT" :key="w.bit" class="p-0"><label class="flex cursor-pointer px-4 py-2.5 hover:bg-muted"><input type="checkbox" class="size-4 accent-brand" :disabled="!mode" :checked="!!((mode?.digits[i as 0 | 1 | 2] ?? 0) & w.bit)" :aria-label="`${who}: ${w.label}`" @change="toggle(i, w.bit)" /></label></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="min-w-0 space-y-4">
      <div>
        <p class="mb-1.5 flex h-[19.5px] items-center text-[13px] font-medium">Written as</p>
        <CopyRows v-if="mode" :rows="rows" label="The permissions" />
        <p v-else class="border border-dashed border-input px-3 py-2 text-[13px] text-muted-foreground">The digits, the letters and the command appear here.</p>
      </div>
      <div v-if="mode" class="border bg-card px-4 py-3 text-[13px] leading-relaxed">
        <p class="flex gap-2.5"><span class="mt-[7px] size-2 shrink-0" :class="SQUARE[advice(mode).tone]" aria-hidden="true" /><span>{{ advice(mode).text }}</span></p>
        <p v-if="special" class="mt-1.5 pl-[18px] text-muted-foreground">{{ special }}.</p>
      </div>
    </div>
  </div>
</template>
