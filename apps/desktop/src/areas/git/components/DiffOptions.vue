<script setup lang="ts">
import { Check, SlidersHorizontal } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { diffPreferences, WHOLE_FILE, type DiffMode } from "../lib/diffPreferences";

/** How diffs are shown: one choice for the whole area. `narrow` leaves out the
 *  side-by-side view where two columns of code do not fit. */
defineProps<{ narrow?: boolean }>();

const CONTEXTS = [
  { lines: 3, label: "Only what changed" },
  { lines: 12, label: "More lines around" },
  { lines: WHOLE_FILE, label: "The whole file" },
];
</script>

<template>
  <div class="flex shrink-0 items-center gap-1.5">
    <SegmentedControl
      v-if="!narrow"
      :model-value="diffPreferences.mode"
      :options="[
        { value: 'unified', label: 'Unified' },
        { value: 'split', label: 'Split' },
      ]"
      variant="plain"
      aria-label="Diff view"
      @update:model-value="diffPreferences.mode = $event as DiffMode"
    />
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <Button variant="ghost" size="sm" class="w-8 px-0 text-muted-foreground" aria-label="Diff options" title="Diff options">
          <SlidersHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          v-for="option in CONTEXTS"
          :key="option.lines"
          @select="diffPreferences.context = option.lines"
        >
          <Check class="size-4" :class="diffPreferences.context !== option.lines && 'invisible'" /> {{ option.label }}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem @select="diffPreferences.ignoreSpace = !diffPreferences.ignoreSpace">
          <Check class="size-4" :class="!diffPreferences.ignoreSpace && 'invisible'" /> Hide changes of white space
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
</template>
