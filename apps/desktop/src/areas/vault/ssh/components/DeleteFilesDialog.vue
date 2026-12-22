<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";

import type { FileEntry } from "../api";
import { plural } from "../lib";
import type { Session } from "../sessions";

/** A server has no trash. Folders, and anything in production, ask for a name. */
const props = defineProps<{ session: Session; entries: FileEntry[] }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [] }>();

const typed = ref("");
watch(open, () => (typed.value = ""));

const what = computed(() => (props.entries.length === 1 ? props.entries[0].name : plural(props.entries.length, "item")));
const folders = computed(() => props.entries.some((e) => e.kind === "folder"));
const production = computed(() => props.session.environment === "production");
const serious = computed(() => folders.value || production.value);
/** What to type: the name, or the verb when there are several. */
const word = computed(() => (props.entries.length === 1 ? props.entries[0].name : "delete"));
const ready = computed(() => !serious.value || typed.value.trim() === word.value);

function confirm(): void {
  if (!ready.value) return;
  open.value = false;
  emit("confirm");
}
</script>

<template>
  <DialogFrame v-model:open="open" :title="`Delete ${what}?`" width="md">
    <form id="delete-files" @submit.prevent="confirm">
      <p class="text-[13px] leading-relaxed text-muted-foreground">
        From <span class="font-semibold text-foreground">{{ session.name }}</span
        ><template v-if="production">, which is <span class="font-semibold text-destructive">production</span></template
        >. {{ folders ? "Everything inside goes too." : "" }} A server has no trash: this cannot be undone.
      </p>
      <ul
        v-if="entries.length > 1"
        class="mt-3 max-h-32 overflow-y-auto border bg-background px-3 py-2 font-mono text-xs"
      >
        <li v-for="e in entries" :key="e.path" class="truncate py-0.5">{{ e.name }}{{ e.kind === "folder" ? "/" : "" }}</li>
      </ul>
      <label v-if="serious" class="mt-4 block text-[13px] font-medium">
        Type <span class="selectable font-mono">{{ word }}</span> to go on
        <Input v-model="typed" class="mt-1.5 font-mono" autocomplete="off" autofocus />
      </label>
    </form>
    <template #footer>
      <Button variant="outline" @click="open = false">Cancel</Button>
      <Button type="submit" form="delete-files" variant="destructive" :disabled="!ready">Delete</Button>
    </template>
  </DialogFrame>
</template>
