<script setup lang="ts">
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { count as counted } from "../lib/format";

/** What was changed and not saved yet, at the foot of the page wherever one has scrolled. */
defineProps<{
  count: number;
  noun?: string;
  action?: string;
  busy?: boolean;
  blocked?: boolean;
  /** What was changed, in a few words, in place of the count. */
  what?: string;
  /** Why it cannot be saved yet; it blocks too. */
  problem?: string | null;
}>();
defineEmits<{ save: []; discard: [] }>();
</script>

<template>
  <div v-if="count" class="sticky bottom-0 z-20 -mx-6 flex items-center gap-3 border-t bg-card px-6 py-3" role="status" data-testid="save-bar">
    <p class="min-w-0 flex-1 truncate text-[13px]">
      <span v-if="busy && what">Being applied. You can leave this page.</span>
      <template v-else-if="what"><span class="font-medium">Not applied yet:</span> <span class="text-muted-foreground">{{ what }}</span></template>
      <template v-else><span class="font-medium">{{ counted(count, noun ?? "change") }}</span> <span class="text-muted-foreground">not saved</span></template>
      <span v-if="problem && !busy" class="ml-3 text-destructive">{{ problem }}</span>
    </p>
    <Button variant="outline" size="sm" :disabled="busy" @click="$emit('discard')">Discard</Button>
    <Button size="sm" :disabled="busy || blocked || !!problem" @click="$emit('save')"><Spinner v-if="busy" class="size-4" /> {{ action ?? "Save" }}</Button>
  </div>
</template>
