<script setup lang="ts">
import { ArrowRight } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { count } from "../../../../lib/format";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { inOrder, waits, type Item, type Kind } from "./read";

/** Plugins or themes, the ones that wait for an update first; one, some or all are updated from here. */
const props = defineProps<{ kind: Kind; items: readonly Item[]; may: boolean; busy: boolean; working: readonly string[] }>();
const emit = defineEmits<{ update: [string[]] }>();

const filter = ref("");
const picked = ref<string[]>([]);
const waiting = computed(() => props.items.filter(waits).map((item) => item.name));
const rows = computed(() => inOrder(props.items).filter((item) => item.name.toLowerCase().includes(filter.value.trim().toLowerCase())));
watch(waiting, (now) => (picked.value = picked.value.filter((name) => now.includes(name))));
const pick = (name: string, on: boolean): void => void (picked.value = on ? [...picked.value, name] : picked.value.filter((n) => n !== name));
const WORDS: Record<string, string> = { active: "Active", parent: "Parent theme", inactive: "Inactive" };
</script>

<template>
  <Section :title="kind === 'plugins' ? 'Plugins' : 'Themes'" :count="items.length" flush>
    <template #actions>
      <Input v-if="items.length > 12" v-model="filter" class="h-8 w-40 text-[13px]" placeholder="Filter" :aria-label="`Filter ${kind}`" />
      <span v-if="!waiting.length && items.length" class="text-[13px] text-muted-foreground">All up to date</span>
      <Button v-else-if="may && waiting.length" variant="outline" size="sm" :disabled="busy" @click="emit('update', picked.length ? picked : [])">
        {{ picked.length ? `Update ${picked.length} chosen` : waiting.length === 1 ? "Update it" : `Update all ${waiting.length}` }}
      </Button>
    </template>
    <p v-if="!rows.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">{{ filter ? `None has “${filter}” in its name.` : "None installed." }}</p>
    <ul v-else class="divide-y" :aria-label="kind">
      <li v-for="item in rows" :key="item.name" class="flex h-11 items-center gap-3 px-5 text-[13px]">
        <template v-if="may && waiting.length > 1">
          <input v-if="waits(item)" type="checkbox" class="size-4 shrink-0 accent-[#84CC16]" :checked="picked.includes(item.name)" :disabled="busy" :aria-label="`Choose ${item.name}`" @change="pick(item.name, ($event.target as HTMLInputElement).checked)" />
          <span v-else class="size-4 shrink-0" />
        </template>
        <span class="selectable min-w-0 flex-1 truncate font-mono text-[12.5px]" :class="item.status === 'inactive' ? 'text-muted-foreground' : 'font-medium'">{{ item.name }}</span>
        <Status class="w-28 shrink-0" :tone="item.status === 'inactive' ? 'idle' : 'ok'">{{ WORDS[item.status] ?? item.status }}</Status>
        <span class="tnum flex w-40 shrink-0 items-center justify-end gap-1.5 font-mono text-[12.5px]">
          <span :class="waits(item) ? 'text-muted-foreground' : ''">{{ item.version }}</span>
          <template v-if="waits(item)"><ArrowRight class="size-3.5 text-faint" aria-label="to" /><span class="font-medium text-warning">{{ item.update_version }}</span></template>
        </span>
        <span v-if="may && waiting.length" class="flex w-[4.5rem] shrink-0 justify-end">
          <Spinner v-if="working.includes(item.name)" class="size-4" />
          <Button v-else-if="waits(item)" variant="ghost" size="sm" class="-mr-3" :disabled="busy" :aria-label="`Update ${item.name}`" @click="emit('update', [item.name])">Update</Button>
        </span>
      </li>
    </ul>
    <template v-if="picked.length" #note>{{ count(picked.length, kind === "plugins" ? "plugin" : "theme") }} chosen. They are updated together, after one snapshot.</template>
  </Section>
</template>
