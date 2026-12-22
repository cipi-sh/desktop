<script setup lang="ts">
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import Secret from "./Secret.vue";

export interface OnceRow {
  label: string;
  value: string;
  masked?: boolean;
}

/** Something the server says once and never again: a password it made, a key.
 *  It is not kept by the app, so it only closes on purpose. */
defineProps<{ title: string; note?: string; rows: readonly OnceRow[]; /** The server says it again when asked: no warning. */ again?: boolean }>();
defineEmits<{ close: [] }>();
</script>

<template>
  <DialogFrame open :title="title" width="lg" :locked="!again" @update:open="$emit('close')">
    <div class="space-y-4">
      <InfoBanner v-if="!again" variant="warning">Shown once. Copy it now: neither the server nor this app says it again.</InfoBanner>
      <p v-if="note" class="text-[13px] leading-relaxed text-muted-foreground">{{ note }}</p>
      <div class="border"><Secret v-for="row in rows" :key="row.label" :label="row.label" :value="row.value" :masked="row.masked" /></div>
      <slot />
    </div>
    <template #footer><Button @click="$emit('close')">{{ again ? "Close" : "I have copied it" }}</Button></template>
  </DialogFrame>
</template>
