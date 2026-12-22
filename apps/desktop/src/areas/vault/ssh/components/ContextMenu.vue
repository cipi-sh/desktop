<script setup lang="ts">
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuRoot, ContextMenuSeparator, ContextMenuTrigger } from "reka-ui";
import type { Component } from "vue";

import { cn } from "@/lib/utils";

export interface MenuEntry {
  label: string;
  icon: Component;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Starts a new group. */
  apart?: boolean;
}

/** The right-click menu of what is in the slot. */
defineProps<{ entries: readonly MenuEntry[]; disabled?: boolean }>();
</script>

<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child :disabled="disabled"><slot /></ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent
        class="z-[60] min-w-[13rem] border bg-popover p-1 text-popover-foreground animate-in fade-in-0"
      >
        <template v-for="entry in entries" :key="entry.label">
          <ContextMenuSeparator v-if="entry.apart" class="-mx-1 my-1 h-px bg-border" />
          <ContextMenuItem
            :disabled="entry.disabled"
            :class="
              cn(
                'flex cursor-pointer select-none items-center gap-2 px-2 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-50',
                entry.danger && 'text-destructive',
              )
            "
            @select="entry.run()"
          >
            <component :is="entry.icon" class="size-4" aria-hidden="true" /> {{ entry.label }}
          </ContextMenuItem>
        </template>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
