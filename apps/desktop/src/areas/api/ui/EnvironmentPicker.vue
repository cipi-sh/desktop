<script setup lang="ts">
import { Check, Layers, SlidersHorizontal } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { dialogs } from "../state";
import { useApi } from "../store";

/** Which values the variables have: local, staging, live. */
const { workspace, environment } = useApi();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child><Button variant="outline" size="sm" class="max-w-52" title="Which values the variables have" data-testid="environment"><Layers /><span class="truncate">{{ environment?.name ?? "No environment" }}</span></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-56">
      <DropdownMenuItem v-for="e in [{ id: null, name: 'No environment' }, ...workspace.environments]" :key="e.id ?? ''" @select="workspace.environment = e.id"><Check class="size-4" :class="workspace.environment !== e.id && 'invisible'" /><span class="truncate">{{ e.name }}</span></DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="dialogs.environments = true"><SlidersHorizontal class="size-4" />Environments and values</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
