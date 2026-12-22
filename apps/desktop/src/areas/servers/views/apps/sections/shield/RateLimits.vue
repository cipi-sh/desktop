<script setup lang="ts">
import { Plus, Trash2 } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Section from "../../../../ui/Section.vue";
import { METHODS, rateProblems, splitRate, type Rate } from "./rules";

/** How often one address may ask for a path. A limit is edited where it stands. */
const props = defineProps<{ rates: readonly Rate[]; max: number }>();
const emit = defineEmits<{ change: [(rates: Rate[]) => void] }>();

const PER = [
  { value: "m", label: "a minute" },
  { value: "s", label: "a second" },
];
const list = ref<HTMLElement | null>(null);
const problems = computed(() => props.rates.map((rate) => rateProblems(rate, props.rates)));
const said = (i: number): string => [props.rates[i].path && problems.value[i].path, problems.value[i].count, problems.value[i].burst].filter(Boolean).join(" ");

const set = (i: number, patch: Partial<Rate>): void => emit("change", (rates) => void Object.assign(rates[i], patch));
function setRate(i: number, patch: { count?: string; per?: string }): void {
  const now = { ...splitRate(props.rates[i].rate), ...patch };
  set(i, { rate: `${now.count}r/${now.per}` });
}
async function add(): Promise<void> {
  emit("change", (rates) => void rates.push({ path: "", rate: "10r/m", method: "POST", burst: 5 }));
  await nextTick();
  const paths = list.value?.querySelectorAll<HTMLInputElement>("input[aria-label=Path]");
  paths?.[paths.length - 1]?.focus();
}
</script>

<template>
  <Section title="Rate limits" description="How often one address may ask for a path. More than that is answered with 429." :count="rates.length" flush>
    <template #actions><Button variant="outline" size="sm" :disabled="rates.length >= max" @click="add"><Plus /> Add limit</Button></template>
    <p v-if="!rates.length" class="px-5 py-6 text-[13px] text-muted-foreground">No limit: every address may ask as often as it likes. A login form is the first place for one.</p>
    <ul v-else ref="list" class="divide-y">
      <li v-for="(rate, i) in rates" :key="i" class="px-5 py-2.5">
        <div class="flex items-center gap-2">
          <Input :model-value="rate.path" class="h-8 min-w-0 flex-1 font-mono text-[12.5px]" :class="rate.path && problems[i].path ? 'border-destructive' : ''" placeholder="/login or /api/*" aria-label="Path" spellcheck="false" @update:model-value="set(i, { path: $event.trim() })" />
          <Select :model-value="rate.method" :options="METHODS" class="w-[7.5rem] text-[13px]" aria-label="Method" @update:model-value="set(i, { method: $event })" />
          <Input :model-value="splitRate(rate.rate).count" class="h-8 w-16 text-right" :class="problems[i].count ? 'border-destructive' : ''" inputmode="numeric" aria-label="Requests" @update:model-value="setRate(i, { count: $event.trim() })" />
          <Select :model-value="splitRate(rate.rate).per" :options="PER" class="w-[6.75rem] text-[13px]" aria-label="In" @update:model-value="setRate(i, { per: $event })" />
          <label class="flex items-center gap-2 text-xs text-muted-foreground" title="How many may come at once before the limit counts">
            burst
            <Input :model-value="rate.burst < 0 ? '' : String(rate.burst)" class="h-8 w-14 text-right text-foreground" :class="problems[i].burst ? 'border-destructive' : ''" inputmode="numeric" aria-label="Burst" @update:model-value="set(i, { burst: $event.trim() === '' ? -1 : Number($event) })" />
          </label>
          <Button variant="ghost" size="icon" class="size-8 text-muted-foreground hover:text-destructive" :aria-label="`Remove the limit on ${rate.path || 'the new path'}`" @click="emit('change', (rates) => void rates.splice(i, 1))"><Trash2 /></Button>
        </div>
        <p v-if="said(i)" class="mt-1.5 text-xs text-destructive" role="alert">{{ said(i) }}</p>
      </li>
    </ul>
  </Section>
</template>
