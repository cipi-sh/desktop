<script setup lang="ts">
import { CircleAlert } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";
import { cn } from "@/lib/utils";

import { dbChange, dbReview } from "./api";
import { describe, summary, toChanges } from "./grid";
import { placeOf, type TableTab, type Workspace } from "./workspace";

/** The pending changes of a table as the SQL they become. All of them are
 *  made, or none. */
const props = defineProps<{ open: boolean; ws: Workspace; tab: TableTab }>();
const emit = defineEmits<{ "update:open": [boolean]; saved: [] }>();

const statements = ref<string[] | null>(null);
const error = ref<string | null>(null);
const failedAt = ref<number | null>(null);
const saving = ref(false);
const save = ref<InstanceType<typeof Button> | null>(null);

const counts = computed(() => summary(props.tab.pending));
const production = computed(() => props.ws.opened?.environment === "production");

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    statements.value = null;
    error.value = null;
    failedAt.value = null;
    try {
      statements.value = await dbReview(placeOf(props.ws, props.tab), toChanges(props.tab.pending).changes);
      await nextTick();
      (save.value?.$el as HTMLElement | undefined)?.focus();
    } catch (e) {
      error.value = (e as IpcError).message;
    }
  },
  { immediate: true },
);

async function submit(): Promise<void> {
  if (saving.value || !statements.value) return;
  const { changes, rows } = toChanges(props.tab.pending);
  saving.value = true;
  error.value = null;
  props.tab.refused = null;
  try {
    const refused = await dbChange(placeOf(props.ws, props.tab), changes);
    if (refused) {
      error.value = refused.message;
      failedAt.value = refused.change;
      props.tab.refused = { row: refused.change === null ? null : (rows[refused.change] ?? null), message: refused.message };
      return;
    }
    emit("saved");
    emit("update:open", false);
  } catch (e) {
    error.value = (e as IpcError).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <DialogFrame
    :open="open"
    :title="production ? `Change ${ws.opened?.name}, in production?` : `Save to ${tab.name}?`"
    width="xl"
    :locked="saving"
    @update:open="emit('update:open', $event)"
  >
    <p class="text-[13px] text-muted-foreground">{{ describe(counts) }}. Either all of it is saved, or nothing is.</p>
    <div v-if="error" role="alert" class="mt-3 flex items-start gap-2 border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px]">
      <CircleAlert class="mt-0.5 size-4 shrink-0 text-destructive" />
      <div class="min-w-0">
        <p class="font-medium text-destructive">{{ statements ? "Nothing was saved" : "The changes could not be prepared" }}</p>
        <p class="selectable mt-0.5 break-words">{{ error }}</p>
      </div>
    </div>
    <div v-if="!statements && !error" class="flex justify-center py-10"><Spinner class="size-5" /></div>
    <ol v-else-if="statements" class="mt-3 max-h-[46vh] overflow-y-auto border bg-background" data-testid="review-statements">
      <li
        v-for="(sql, i) in statements"
        :key="i"
        :class="cn('selectable flex gap-3 border-b px-3 py-2 font-mono text-[12px] leading-relaxed last:border-b-0', failedAt === i && 'bg-destructive/10')"
      >
        <span :class="cn('w-6 shrink-0 text-right text-faint', failedAt === i && 'font-semibold text-destructive')">{{ i + 1 }}</span>
        <span class="min-w-0 whitespace-pre-wrap break-words" :class="/^DELETE/.test(sql) && 'text-destructive'">{{ sql }}</span>
      </li>
    </ol>
    <template #footer-start>
      <Button
        v-if="statements"
        variant="ghost"
        size="sm"
        @click="copyWithToast(statements.map((s) => `${s};`).join('\n'), { title: 'Copied the SQL' })"
        >Copy the SQL</Button
      >
    </template>
    <template #footer>
      <Button variant="outline" :disabled="saving" @click="emit('update:open', false)">Cancel</Button>
      <Button ref="save" :variant="production || counts.deleted ? 'destructive' : 'default'" :disabled="saving || !statements" @click="submit">
        <Spinner v-if="saving" class="!size-3.5 text-current" />
        Save {{ counts.total === 1 ? "the change" : `${counts.total} changes` }}
      </Button>
    </template>
  </DialogFrame>
</template>
