<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";

import { plural } from "../lib";
import type { Session } from "../sessions";
import { useTransfers } from "../transfers";

/** Asks what to do with names that are already where they would go. */
const props = defineProps<{ session: Session }>();
const { conflictAsk } = useTransfers();
const ask = computed(() => (conflictAsk.value?.session === props.session.key ? conflictAsk.value : null));
const title = computed(() =>
  ask.value?.names.length === 1
    ? `${ask.value.names[0]} is already there`
    : `${plural(ask.value?.names.length ?? 0, "item")} are already there`,
);
</script>

<template>
  <DialogFrame :open="ask !== null" :title="title" width="md" @update:open="$event || ask?.answer(null)">
    <p class="text-[13px] leading-relaxed text-muted-foreground">
      In <span class="break-all font-mono text-foreground">{{ ask?.folder }}</span
      >. A folder is merged with the one that is there; the choice is for the files.
    </p>
    <ul v-if="(ask?.names.length ?? 0) > 1" class="mt-3 max-h-40 overflow-y-auto border bg-background px-3 py-2 font-mono text-xs">
      <li v-for="name in ask?.names" :key="name" class="truncate py-0.5">{{ name }}</li>
    </ul>
    <template #footer-start>
      <Button variant="ghost" @click="ask?.answer(null)">Cancel</Button>
    </template>
    <template #footer>
      <Button variant="outline" @click="ask?.answer('skip')">Skip</Button>
      <Button variant="outline" @click="ask?.answer('keep_both')">Keep both</Button>
      <Button variant="destructive" @click="ask?.answer('replace')">Replace</Button>
    </template>
  </DialogFrame>
</template>
