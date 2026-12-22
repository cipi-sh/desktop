<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import type { IpcError } from "@/ipc/client";

import type { FileEntry } from "../api";
import { isFolder, octal, permissions, plural } from "../lib";

/** Who can read, change and run some files. */
const props = defineProps<{ entries: FileEntry[]; apply: (mode: number, inside: boolean) => Promise<void> }>();
const open = defineModel<boolean>("open", { required: true });

const WHO = [
  { label: "Owner", shift: 6 },
  { label: "Group", shift: 3 },
  { label: "Everyone else", shift: 0 },
];
const WHAT = [
  { label: "Read", bit: 4 },
  { label: "Write", bit: 2 },
  { label: "Run", bit: 1 },
];

const mode = ref(0);
const text = ref("");
const inside = ref(false);
const busy = ref(false);
const problem = ref("");

watch(open, (isOpen) => {
  if (!isOpen) return;
  mode.value = (props.entries[0]?.mode ?? 0o644) & 0o7777;
  text.value = octal(mode.value);
  inside.value = false;
  problem.value = "";
}, { immediate: true });

const folders = computed(() => props.entries.some(isFolder));
const title = computed(() =>
  props.entries.length === 1 ? `Permissions of ${props.entries[0].name}` : `Permissions of ${plural(props.entries.length, "item")}`,
);
const valid = computed(() => /^[0-7]{3,4}$/.test(text.value));

function toggle(shift: number, bit: number): void {
  mode.value ^= bit << shift;
  text.value = octal(mode.value);
}
watch(text, () => {
  if (valid.value) mode.value = Number.parseInt(text.value, 8);
});

async function save(): Promise<void> {
  if (!valid.value || busy.value) return;
  busy.value = true;
  try {
    await props.apply(mode.value, inside.value);
    open.value = false;
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame v-model:open="open" :title="title" width="md">
    <form id="file-mode" @submit.prevent="save">
      <table class="w-full border text-[13px]">
        <thead>
          <tr class="border-b bg-background text-left text-xs text-muted-foreground">
            <th class="px-3 py-2 font-medium" />
            <th v-for="what in WHAT" :key="what.label" class="w-16 px-3 py-2 text-center font-medium">{{ what.label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="who in WHO" :key="who.label" class="border-b last:border-b-0">
            <th class="px-3 py-2 text-left font-medium">{{ who.label }}</th>
            <td v-for="what in WHAT" :key="what.label" class="px-3 py-2 text-center">
              <input
                type="checkbox"
                class="accent-[hsl(var(--brand))]"
                :checked="((mode >> who.shift) & what.bit) !== 0"
                :aria-label="`${who.label}: ${what.label.toLowerCase()}`"
                @change="toggle(who.shift, what.bit)"
              />
            </td>
          </tr>
        </tbody>
      </table>
      <div class="mt-4 flex items-center gap-3 text-[13px]">
        <label class="flex items-center gap-2.5 font-medium">
          As a number
          <Input v-model="text" class="w-20 font-mono" maxlength="4" :aria-invalid="valid ? undefined : true" />
        </label>
        <span class="font-mono text-muted-foreground">{{ valid ? permissions(mode) : "Three digits from 0 to 7" }}</span>
      </div>
      <label v-if="folders" class="mt-4 flex cursor-pointer items-start gap-2.5 text-[13px]">
        <input v-model="inside" type="checkbox" class="mt-0.5 accent-[hsl(var(--brand))]" />
        <span>
          Also everything inside
          <span class="block text-xs text-muted-foreground">
            Files inside only get “run” if they had it, so 755 leaves them at 644.
          </span>
        </span>
      </label>
      <p v-if="problem" role="alert" class="mt-3 text-[13px] text-destructive">{{ problem }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button type="submit" form="file-mode" :disabled="!valid || busy">Change permissions</Button>
    </template>
  </DialogFrame>
</template>
