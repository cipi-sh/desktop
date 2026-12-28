<script setup lang="ts">
import { computed } from "vue";

import CopyText from "@/areas/servers/ui/CopyText.vue";
import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import { advice, letters, octal, readMode, type Mode } from "../lib/chmod";
import { kept } from "../lib/kept";

const WHO = ["Owner", "Group", "Others"] as const;
const WHAT = [{ bit: 4, label: "Read" }, { bit: 2, label: "Write" }, { bit: 1, label: "Execute, or enter" }] as const;
const USUAL = [{ mode: "755", for: "folders" }, { mode: "644", for: "files" }, { mode: "600", for: ".env and keys" }, { mode: "775", for: "storage, with a group" }];

const text = kept("chmod.text", "755");
const mode = computed(() => readMode(text.value));

function toggle(who: number, bit: number): void {
  if (!mode.value) return;
  const digits = [...mode.value.digits] as Mode["digits"];
  digits[who as 0 | 1 | 2] ^= bit;
  text.value = octal({ digits });
}
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="Permissions" :error="mode ? null : 'Three digits from 0 to 7, or the letters of ls: rwxr-xr-x.'" class="max-w-xs"><Input :id="id" v-model="text" class="bg-card font-mono text-[15px]" autofocus /></Field>
    <div class="flex flex-wrap gap-2"><Button v-for="u in USUAL" :key="u.mode" variant="outline" size="sm" @click="text = u.mode"><span class="font-mono">{{ u.mode }}</span> {{ u.for }}</Button></div>
    <template v-if="mode">
      <Section flush>
        <table class="w-full text-left text-[13px]">
          <thead><tr class="border-b"><th class="px-5 py-2 font-medium text-muted-foreground"><span class="sr-only">Who</span></th><th v-for="w in WHAT" :key="w.bit" class="px-4 py-2 font-medium text-muted-foreground">{{ w.label }}</th></tr></thead>
          <tbody>
            <tr v-for="(who, i) in WHO" :key="who" class="border-b last:border-b-0">
              <th class="px-5 py-2 font-medium">{{ who }}</th>
              <td v-for="w in WHAT" :key="w.bit" class="px-4 py-2"><input type="checkbox" class="size-4 accent-brand" :checked="!!((mode.digits[i as 0 | 1 | 2] ?? 0) & w.bit)" :aria-label="`${who}: ${w.label}`" @change="toggle(i, w.bit)" /></td>
            </tr>
          </tbody>
        </table>
      </Section>
      <Status :tone="advice(mode).tone">{{ advice(mode).text }}</Status>
      <div class="flex flex-wrap gap-x-8 gap-y-2"><CopyText :value="letters(mode)" /><CopyText :value="`chmod ${octal(mode)} `" /></div>
    </template>
  </div>
</template>
