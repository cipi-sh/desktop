<script setup lang="ts">
import { ArrowDown, ArrowUp, Copy, CornerDownRight, Plus, Trash2 } from "lucide-vue-next";

import RowMenu from "../../../../ui/RowMenu.vue";
import { DEEPEST, does, listOf, samePlace, type Place, type Rule } from "./rules";

/** The rules as they are nested. One is opened by choosing it; the box says whether it counts. */
const props = defineProps<{ rules: readonly Rule[]; place?: Place; open: Place | null; off?: boolean }>();
const emit = defineEmits<{ open: [Place]; add: [Place]; copy: [Place]; move: [Place, number]; remove: [Place]; toggle: [Place, boolean] }>();
const at = (i: number): number[] => [...(props.place ?? []), i];
const depth = (): number => props.place?.length ?? 0;
const nameOf = (rule: Rule, i: number): string => rule.id || `rule ${i + 1}`;
const says = (rule: Rule): string => does(rule).join(" · ") || (rule.rules?.length ? "Says which pages the ones inside are about" : "Does nothing yet");
</script>

<template>
  <ul :role="depth() ? 'group' : 'tree'" :aria-label="depth() ? undefined : 'Page rules'">
    <li v-for="(rule, i) in rules" :key="i" role="treeitem" :aria-selected="samePlace(open, at(i))" class="border-b last:border-b-0" :class="depth() ? 'last:border-b-0' : ''">
      <div class="group/rule flex items-start gap-2.5 py-2.5 pr-2" :class="samePlace(open, at(i)) ? 'bg-selected' : 'hover:bg-muted/50'" :style="{ paddingLeft: `${1 + depth() * 1.1}rem` }">
        <CornerDownRight v-if="depth()" class="mt-1 size-3.5 shrink-0 text-faint" aria-hidden="true" />
        <input type="checkbox" class="mt-1 size-4 shrink-0 cursor-pointer accent-[#84CC16]" :checked="rule.enabled !== false" :aria-label="`${nameOf(rule, i)} is on`" @change="emit('toggle', at(i), ($event.target as HTMLInputElement).checked)" />
        <button type="button" class="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" :class="rule.enabled === false || off ? 'opacity-55' : ''" :aria-label="`Open ${nameOf(rule, i)}`" @click="emit('open', at(i))">
          <span class="flex min-w-0 items-baseline gap-2">
            <span class="shrink-0 font-mono text-[12.5px] font-medium">{{ nameOf(rule, i) }}</span>
            <span class="truncate font-mono text-xs text-muted-foreground">{{ listOf(rule.match).join(", ") || "every page" }}</span>
          </span>
          <span class="mt-0.5 block truncate text-xs text-muted-foreground" :title="says(rule)">{{ says(rule) }}</span>
        </button>
        <RowMenu
          class="-my-0.5"
          :name="nameOf(rule, i)"
          :actions="[
            { label: 'Add a rule inside', icon: Plus, run: () => emit('add', at(i)), blocked: depth() >= DEEPEST ? 'Six levels at most' : null },
            { label: 'Copy', icon: Copy, run: () => emit('copy', at(i)) },
            i > 0 && { label: 'Move up', icon: ArrowUp, run: () => emit('move', at(i), -1) },
            i < rules.length - 1 && { label: 'Move down', icon: ArrowDown, run: () => emit('move', at(i), 1) },
            { label: 'Remove', icon: Trash2, danger: true, run: () => emit('remove', at(i)) },
          ]"
        />
      </div>
      <RuleTree
        v-if="rule.rules?.length"
        class="border-t"
        :rules="rule.rules"
        :place="at(i)"
        :open="open"
        :off="off || rule.enabled === false"
        @open="emit('open', $event)"
        @add="emit('add', $event)"
        @copy="emit('copy', $event)"
        @move="(p, by) => emit('move', p, by)"
        @remove="emit('remove', $event)"
        @toggle="(p, on) => emit('toggle', p, on)"
      />
    </li>
  </ul>
</template>
