<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowRight, GitMerge, SkipForward, X } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";

import { many } from "../lib/words";
import type { Repo } from "../useRepo";

/** Something git began and needs help with: what it is, what is missing, and
 *  the way on or back. */
const props = defineProps<{ repo: Repo }>();

const operation = computed(() => props.repo.snapshot.value?.operation ?? null);
const conflicts = computed(() => props.repo.snapshot.value?.status.files.filter((f) => f.conflict).length ?? 0);
const busy = computed(() => props.repo.busy.value !== null);
const leaving = ref(false);

const title = computed(() => {
  const { kind, branch, other, step } = operation.value ?? {};
  const where = branch ?? "this branch";
  const at = step && step[1] > 1 ? `, commit ${step[0]} of ${step[1]}` : "";
  switch (kind) {
    case "merge":
      return `Merging ${other} into ${where}`;
    case "rebase":
      return `Putting your commits on top of ${other}${at}`;
    case "cherry_pick":
      return `Copying commit ${other} to ${where}`;
    case "revert":
      return `Undoing commit ${other} on ${where}`;
    case "patches":
      return `Applying patches to ${where}${at}`;
    default:
      return "The stash conflicts with what was here";
  }
});
const next = computed(() => {
  if (conflicts.value) {
    return `${many(conflicts.value, "file")} in conflict: open each one below and decide what stays.`;
  }
  if (operation.value?.kind === "merge") return "Every conflict is settled. Check the message, then finish the merge.";
  return "Every conflict is settled.";
});
const way = computed(() => (operation.value?.kind === "merge" ? "Cancel the merge" : "Cancel"));
</script>

<template>
  <div
    v-if="operation || conflicts"
    class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-warning/40 bg-warning/10 px-6 py-2.5"
    role="status"
    data-testid="operation"
  >
    <GitMerge class="size-4 shrink-0 text-warning" aria-hidden="true" />
    <div class="min-w-0 flex-1 basis-[300px]">
      <p class="truncate text-[13px] font-semibold">{{ title }}</p>
      <p class="text-[12.5px] text-muted-foreground">{{ next }}</p>
    </div>
    <div v-if="operation" class="flex shrink-0 items-center gap-2">
      <Button variant="outline" size="sm" :disabled="busy" @click="leaving = true"><X /> {{ way }}</Button>
      <Button
        v-if="operation.kind !== 'merge'"
        variant="outline"
        size="sm"
        :disabled="busy"
        title="Leaves this commit out and goes on with the next"
        @click="repo.act({ do: 'skip' })"
      >
        <SkipForward /> Skip this commit
      </Button>
      <Button
        v-if="operation.kind !== 'merge'"
        size="sm"
        :disabled="busy || conflicts > 0"
        data-testid="continue"
        @click="repo.act({ do: 'continue' })"
      >
        <ArrowRight /> Continue
      </Button>
    </div>
  </div>

  <ConfirmDialog
    v-model:open="leaving"
    :title="`${way}?`"
    :confirm-label="way"
    tone="danger"
    :icon="X"
    @confirm="repo.act({ do: 'abort' })"
  >
    The branch goes back to how it was before. The conflicts you settled are lost.
  </ConfirmDialog>
</template>
