<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowRight, Rocket } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Select from "@/components/ui/Select.vue";

import type { Branch } from "../api";
import type { Repo } from "../useRepo";

/** Merges a branch into the one that goes live, and pushes it. */
const props = defineProps<{ repo: Repo; from: string | null; branches: readonly Branch[]; into?: string | null }>();
const emit = defineEmits<{ close: [] }>();

const to = ref("");
const choices = computed(() => {
  const names = props.branches.map((b) => b.name).filter((name) => name !== props.from);
  return props.into && !names.includes(props.into) ? [props.into, ...names] : names;
});
watch(
  () => props.from,
  () => {
    const wanted = [props.into, "production", "prod", props.repo.snapshot.value?.default_branch, "main", "master"];
    to.value = wanted.find((name) => name && choices.value.includes(name)) ?? choices.value[0] ?? "";
  },
  { immediate: true },
);

function promote(): void {
  const { from } = props;
  emit("close");
  if (from && to.value) void props.repo.act({ do: "promote", from, to: to.value });
}
</script>

<template>
  <DialogFrame :open="from !== null" title="Promote a branch" width="md" @update:open="emit('close')">
    <form id="git-promote" class="space-y-4" @submit.prevent="promote">
      <div class="flex items-center gap-3">
        <span class="flex h-9 min-w-0 flex-1 items-center border bg-muted px-3 font-mono text-[12.5px]"><span class="truncate">{{ from }}</span></span>
        <ArrowRight class="size-4 shrink-0 text-faint" />
        <Select
          v-model="to"
          class="h-9 min-w-0 flex-1 font-mono text-[12.5px]"
          :options="choices.map((name) => ({ value: name, label: name }))"
          aria-label="Promote to"
        />
      </div>
      <p class="text-[13px] leading-relaxed text-muted-foreground">
        <span class="font-mono text-[12px]">{{ from }}</span> is merged into
        <span class="font-mono text-[12px]">{{ to }}</span> and pushed, then you are back on the branch you are on now. The
        apps that deploy <span class="font-mono text-[12px]">{{ to }}</span> on every push go live with it. With conflicts,
        nothing changes.
      </p>
    </form>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button type="submit" form="git-promote" :disabled="!to"><Rocket /> Merge and push</Button>
    </template>
  </DialogFrame>
</template>
