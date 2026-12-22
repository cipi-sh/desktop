<script setup lang="ts">
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { count as counted } from "../lib/format";

/** What was changed and not saved yet, at the foot of the page wherever one has scrolled. */
defineProps<{ count: number; noun?: string; action?: string; busy?: boolean; blocked?: boolean }>();
defineEmits<{ save: []; discard: [] }>();
</script>

<template>
  <div v-if="count" class="sticky bottom-0 z-20 -mx-6 flex items-center gap-3 border-t bg-card px-6 py-3" role="status" data-testid="save-bar">
    <p class="flex-1 text-[13px]"><span class="font-medium">{{ counted(count, noun ?? "change") }}</span> <span class="text-muted-foreground">not saved</span></p>
    <Button variant="outline" size="sm" :disabled="busy" @click="$emit('discard')">Discard</Button>
    <Button size="sm" :disabled="busy || blocked" @click="$emit('save')"><Spinner v-if="busy" class="size-4" /> {{ action ?? "Save" }}</Button>
  </div>
</template>
