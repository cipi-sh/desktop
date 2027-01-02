<script setup lang="ts">
import { ArrowRight, TriangleAlert } from "lucide-vue-next";
import { computed, nextTick, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Modal from "@/components/ui/Modal.vue";
import Spinner from "@/components/ui/Spinner.vue";

import FileIcon from "./FileIcon.vue";
import { baseName, folderOf } from "./paths";
import type { Engine } from "./useEngine";

/** Asks what a change needs, and shows what it does before it is done. */
const props = defineProps<{ engine: Engine }>();
const emit = defineEmits<{ closed: [] }>();

const now = computed(() => props.engine.changing.value);
const open = computed(() => !!now.value && (!!now.value.action.asks || !!now.value.plan));
const value = ref("");
const field = ref<HTMLInputElement | null>(null);
/** The places that are left as they are. */
const skipped = reactive(new Set<number>());

watch(
  () => now.value?.action,
  async (action) => {
    if (!action?.asks) return;
    value.value = action.asks[1];
    await nextTick();
    field.value?.focus();
    field.value?.select();
  },
);
watch(
  () => now.value?.plan,
  (plan) => {
    skipped.clear();
    // What only has the same name is for the user to say.
    for (const file of plan?.files ?? []) for (const change of file.changes) if (!change.sure) skipped.add(change.id);
  },
);
const all = computed(() => now.value?.plan?.files.flatMap((f) => f.changes) ?? []);
const count = computed(() => all.value.filter((c) => !skipped.has(c.id)).length);
const doing = computed(() => {
  const plan = now.value?.plan;
  if (!plan) return "Continue";
  const places = count.value ? `Change ${count.value} ${count.value === 1 ? "place" : "places"}` : "";
  const moves = plan.moves.length ? `${places ? "move" : "Move"} ${plan.moves.length} ${plan.moves.length === 1 ? "file" : "files"}` : "";
  return [places, moves].filter(Boolean).join(" and ") || "Nothing to change";
});
function toggle(ids: number[], on: boolean): void {
  for (const id of ids) if (on) skipped.delete(id);
  else skipped.add(id);
}
function submit(): void {
  const asked = now.value;
  if (!asked || asked.busy) return;
  if (asked.plan) void props.engine.commit(asked.plan, [...skipped]);
  else void props.engine.propose(value.value.trim());
}
function close(): void {
  props.engine.changing.value = null;
  emit("closed");
}
/** Another name is another plan. */
function typed(): void {
  if (now.value) Object.assign(now.value, { plan: null, error: "" });
}
/** What is the same at the two ends is not shown in colour. */
function parts(before: string, after: string): { start: string; before: string; after: string; end: string } {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) from += 1;
  let to = 0;
  while (to < before.length - from && to < after.length - from && before[before.length - 1 - to] === after[after.length - 1 - to]) to += 1;
  // A whole word is easier to read than the letters that changed in it.
  while (from > 0 && /[\w$]/.test(before[from - 1] ?? "")) from -= 1;
  while (to > 0 && /\w/.test(before[before.length - to] ?? "")) to -= 1;
  return { start: before.slice(0, from), before: before.slice(from, before.length - to), after: after.slice(from, after.length - to), end: before.slice(before.length - to) };
}
const short = (text: string): string => (text.includes("\n") ? text : text.trimStart());
</script>

<template>
  <Modal :open="open" :title="now?.plan?.title ?? now?.action.title ?? ''" :size="now?.plan ? 'lg' : 'md'" @update:open="close">
    <form v-if="now" id="code-change" class="flex flex-col gap-4" data-testid="code-change" @submit.prevent="submit">
      <label v-if="now.action.asks" class="flex flex-col gap-1.5 text-[13px]">
        <span class="text-muted-foreground">{{ now.action.asks[0] }}</span>
        <input ref="field" v-model="value" class="h-9 border bg-card px-3 font-mono text-[13px] outline-none focus:border-ring" spellcheck="false" autocomplete="off" @input="typed" />
      </label>
      <p v-if="now.error" class="flex items-start gap-2 text-[13px] text-destructive" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" />{{ now.error }}</p>
      <template v-if="now.plan">
        <ul v-if="now.plan.notes.length" class="flex flex-col gap-1 border-l-2 border-warning pl-3 text-[13px]"><li v-for="note in now.plan.notes" :key="note">{{ note }}</li></ul>
        <ul v-if="now.plan.moves.length" class="flex flex-col gap-1 font-mono text-[12px]">
          <li v-for="move in now.plan.moves" :key="move.from" class="flex flex-wrap items-center gap-x-2"><span class="text-muted-foreground">{{ move.from }}</span><ArrowRight class="size-3 shrink-0 text-faint" /><span>{{ move.to }}</span></li>
        </ul>
        <section v-for="file in now.plan.files" :key="file.path" class="border">
          <label class="flex cursor-pointer items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-[13px]">
            <input type="checkbox" class="accent-[hsl(var(--brand))]" :checked="file.changes.every((c) => !skipped.has(c.id))" @change="toggle(file.changes.map((c) => c.id), ($event.target as HTMLInputElement).checked)" />
            <FileIcon :path="file.path" /><span class="shrink-0">{{ baseName(file.path) }}</span><span class="min-w-0 truncate text-xs text-faint">{{ folderOf(file.path) }}</span>
          </label>
          <label v-for="change in file.changes" :key="change.id" class="flex cursor-pointer items-start gap-2 px-3 py-1 font-mono text-[12px] hover:bg-accent/50" :class="skipped.has(change.id) && 'text-muted-foreground'">
            <input type="checkbox" class="mt-[3px] accent-[hsl(var(--brand))]" :checked="!skipped.has(change.id)" @change="toggle([change.id], ($event.target as HTMLInputElement).checked)" />
            <span class="w-8 shrink-0 text-right text-faint">{{ change.line }}</span>
            <span class="min-w-0 flex-1 whitespace-pre-wrap break-words">
              <template v-for="p in [parts(short(change.before), short(change.after))]" :key="p.start">{{ p.start }}<del v-if="p.before" class="bg-destructive/15 text-destructive">{{ p.before }}</del><ins v-if="p.after" class="bg-success/15 text-success no-underline">{{ p.after }}</ins>{{ p.end }}</template>
            </span>
            <span v-if="!change.sure" class="shrink-0 font-sans text-[11px] text-warning" title="It has the same name, and nobody says it is the same thing">perhaps</span>
          </label>
        </section>
      </template>
    </form>
    <template #footer>
      <span v-if="now?.busy" class="mr-auto flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-3.5" />Reading the code</span>
      <Button variant="outline" @click="close">Cancel</Button>
      <Button type="submit" form="code-change" :disabled="!now || now.busy || (!!now.plan && !count && !now.plan.moves.length)" data-testid="code-change-go">{{ doing }}</Button>
    </template>
  </Modal>
</template>
