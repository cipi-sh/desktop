<script setup lang="ts">
import { computed, ref, watch } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";

import Check from "../../../ui/Check.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import { isSecret, type Change, type Changes } from "./text";

/** What saving changes, line by line, before it does. */
const props = defineProps<{ changes: Changes; busy: boolean; moved: boolean; problem: string | null; production: boolean; app: string; warning: string | null }>();
const open = defineModel<boolean>("open", { required: true });
defineEmits<{ save: [] }>();
const show = ref(false);
watch(open, () => (show.value = false));
const covered = computed(() => props.changes.list.some(({ key }) => isSecret(key)));
const said = (change: Change, value: string | null): string => (value === "" ? "(empty)" : isSecret(change.key) && !show.value ? "••••••••" : (value ?? ""));
</script>

<template>
  <FormDialog v-model:open="open" :title="`Save the .env of ${app}?`" action="Save .env" width="xl" :busy="busy" @submit="$emit('save')">
    <InfoBanner v-if="moved" variant="warning">Somebody changed the file on the server while you were editing. Your changes are now on top of theirs. Look again, then save.</InfoBanner>
    <InfoBanner v-if="warning" variant="warning">{{ warning }}</InfoBanner>
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
    <ul v-if="changes.list.length" class="scrollbar-slim max-h-[44vh] overflow-y-auto border bg-background font-mono text-[12.5px]">
      <li v-for="change in changes.list" :key="change.key" class="border-b last:border-b-0" :data-change="change.kind">
        <p v-if="change.from !== null" class="flex gap-3 bg-destructive/10 px-3 py-1.5"><span class="select-none text-destructive" aria-label="Removed">-</span><span class="selectable min-w-0 whitespace-pre-wrap break-all">{{ change.key }}=<span class="text-muted-foreground">{{ said(change, change.from) }}</span></span></p>
        <p v-if="change.to !== null" class="flex gap-3 bg-live/10 px-3 py-1.5"><span class="select-none text-brand" aria-label="Added">+</span><span class="selectable min-w-0 whitespace-pre-wrap break-all">{{ change.key }}={{ said(change, change.to) }}</span></p>
      </li>
    </ul>
    <p v-if="changes.order || changes.rest" class="text-[13px] text-muted-foreground">{{ changes.list.length ? "Also changed: " : "Changed: " }}{{ [changes.order ? "the order of the variables" : "", changes.rest ? "comments, blank lines or quotes" : ""].filter(Boolean).join(", and ") }}.</p>
    <template #footer-start><Check v-if="covered" v-model="show" label="Show the secrets" /><span v-else-if="production">This is a production app.</span></template>
  </FormDialog>
</template>
