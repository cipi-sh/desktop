<script setup lang="ts">
import { MoreHorizontal } from "lucide-vue-next";
import { computed, type Component } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Spinner from "@/components/ui/Spinner.vue";

export interface RowAction {
  label: string;
  run: () => void;
  icon?: Component;
  danger?: boolean;
  /** Why it cannot be done now; the action stays, and says so. */
  blocked?: string | null;
}

/** What can be done with one row, behind three dots. The dangerous ones last. */
const props = defineProps<{ name: string; actions: readonly (RowAction | null | false)[]; busy?: boolean }>();
const shown = computed(() => props.actions.filter((a): a is RowAction => !!a));
const groups = computed(() => [shown.value.filter((a) => !a.danger), shown.value.filter((a) => a.danger)].filter((g) => g.length));
</script>

<template>
  <DropdownMenu v-if="shown.length">
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" size="icon" class="size-8" :disabled="busy" :aria-label="`Actions for ${name}`">
        <Spinner v-if="busy" class="size-4" />
        <MoreHorizontal v-else />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="min-w-44">
      <template v-for="(group, i) in groups" :key="i">
        <DropdownMenuSeparator v-if="i > 0" />
        <DropdownMenuItem
          v-for="action in group"
          :key="action.label"
          :disabled="!!action.blocked"
          :class="action.danger ? 'text-destructive focus:text-destructive' : ''"
          @select="action.run"
        >
          <component :is="action.icon" v-if="action.icon" class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0">
            <span class="block text-[13px]">{{ action.label }}</span>
            <span v-if="action.blocked" class="block max-w-56 text-xs text-muted-foreground">{{ action.blocked }}</span>
          </span>
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
