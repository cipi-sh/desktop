<script setup lang="ts">
import { ChevronDown, Plus } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { ItemKind } from "../api";
import { KIND_ORDER, KINDS } from "../kinds";

/** "New password" on the page of passwords, a menu of kinds elsewhere. */
defineProps<{ kind?: ItemKind | null }>();
const emit = defineEmits<{ create: [ItemKind] }>();
</script>

<template>
  <Button v-if="kind" variant="outline" size="sm" data-testid="new-item" @click="emit('create', kind)">
    <Plus /> New {{ KINDS[kind].one }}
  </Button>
  <DropdownMenu v-else>
    <DropdownMenuTrigger as-child>
      <Button variant="outline" size="sm" data-testid="new-item"><Plus /> New item <ChevronDown class="!size-3.5" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-52">
      <DropdownMenuItem v-for="option in KIND_ORDER" :key="option" @select="emit('create', option)">
        <component :is="KINDS[option].icon" class="size-4 text-muted-foreground" />
        <span class="first-letter:uppercase">{{ KINDS[option].one }}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
