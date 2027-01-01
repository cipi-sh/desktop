<script setup lang="ts">
import { Check, MessagesSquare, Plus, Sparkles, Split, Trash2, Undo2, X } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import GrowingText from "@/areas/brief/ui/GrowingText.vue";
import Markdown from "@/components/markdown/Markdown.vue";
import Button from "@/components/ui/Button.vue";
import Modal from "@/components/ui/Modal.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { COLUMNS, sentBack, type Status, type Task } from "../lib/task";

/** A task: what it is, when it is done, and who does it. */
const props = defineProps<{ task: Task | null; busy: boolean; waiting: boolean; talk?: string }>();
const emit = defineEmits<{ close: []; save: [Task]; give: [Task]; split: [Task]; trash: [Task]; talk: [chat: string]; from: [path: string] }>();

const draft = ref<Task | null>(null);
/** Why it goes back, while it is written. */
const back = ref<string | null>(null);
let first = "";
/** What counts as a change: not a line still to be written. */
const sign = (t: Task | null): string => (t ? JSON.stringify([t.path, t.status, t.order, t.title.trim(), t.text.trim(), t.rest.trim(), t.from, t.checks.flatMap((c) => (c.text.trim() ? [[c.done, c.text.trim()]] : []))]) : "");
watch(
  () => props.task,
  (now) => {
    // What is being typed is not taken away by what the file says now.
    if (now && draft.value?.path === now.path && (sign(draft.value) !== first || sign(now) === first)) return;
    draft.value = now ? (JSON.parse(JSON.stringify(now)) as Task) : null;
    first = sign(draft.value);
    back.value = null;
  },
  { immediate: true },
);
function keep(): void {
  if (!draft.value || sign(draft.value) === first) return;
  first = sign(draft.value);
  emit("save", draft.value);
}
function close(): void {
  keep();
  emit("close");
}
function move(status: string): void {
  if (!draft.value) return;
  draft.value.status = status as Status;
  keep();
}
const list = ref<HTMLElement | null>(null);
function addCheck(after = (draft.value?.checks.length ?? 0) - 1): void {
  draft.value?.checks.splice(after + 1, 0, { text: "", done: false });
  void nextTick(() => list.value?.querySelectorAll("textarea")[after + 1]?.focus());
}
const why = ref<HTMLElement | null>(null);
watch(back, (now, was) => void (now === "" && was === null && nextTick(() => why.value?.scrollIntoView?.({ block: "end" }))));
function sendBack(): void {
  if (!draft.value) return;
  draft.value = sentBack(draft.value, back.value ?? "");
  back.value = null;
  keep();
}
const give = (): void => void (draft.value && (keep(), emit("give", draft.value)));
const name = computed(() => (draft.value?.status === "doing" ? "Go on with it" : "Give it to the assistant"));
</script>

<template>
  <Modal :open="!!draft" :title="`Task ${draft?.number ?? ''}`" size="lg" @update:open="close">
    <div v-if="draft" class="space-y-5" data-testid="task-dialog">
      <GrowingText v-model="draft.title" one-line label="Title" placeholder="What has to be done" class="bg-transparent text-[20px] font-bold leading-snug" data-testid="task-title" @enter="keep" @done="keep" />
      <SegmentedControl :model-value="draft.status" :options="COLUMNS.map((c) => ({ value: c.status, label: c.name }))" aria-label="Where it is" @update:model-value="move" />
      <div v-if="busy || waiting" class="flex items-center gap-2.5 border-l-2 border-l-live bg-muted px-3 py-2 text-[13px]"><span class="size-2 bg-live" :class="busy && 'animate-pulse'" /><span class="flex-1">{{ busy ? "The assistant is on it." : "The assistant does it after what it is doing." }}</span></div>
      <div>
        <p class="mb-1 text-[13px] font-semibold">What and why</p>
        <GrowingText v-model="draft.text" label="What and why" placeholder="What is wanted, and what for. Leave how to who does it." :rows="3" class="border bg-background px-3 py-2.5 text-[14px] leading-relaxed focus:border-brand" data-testid="task-text" @done="keep" />
        <p v-if="draft.from.length" class="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">From <button v-for="f in draft.from" :key="f" type="button" class="bg-secondary px-1.5 py-0.5 font-mono text-[11px] hover:text-foreground hover:underline" @click="emit('from', f)">{{ f }}</button></p>
      </div>
      <div>
        <p class="mb-1 text-[13px] font-semibold">Done when</p>
        <div ref="list" class="border bg-background">
          <div v-for="(c, i) in draft.checks" :key="i" class="group flex items-start gap-2.5 border-b px-3 py-2">
            <input v-model="c.done" type="checkbox" class="mt-[3px] size-4 shrink-0 accent-[hsl(var(--brand))]" :aria-label="c.text || 'Done'" @change="keep" />
            <GrowingText v-model="c.text" one-line label="Done when" class="bg-transparent text-[14px] leading-relaxed" :class="c.done && 'text-muted-foreground'" @enter="addCheck(i)" @done="keep" />
            <button type="button" class="mt-0.5 text-faint opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100" aria-label="Remove the line" @click="draft.checks.splice(i, 1), keep()"><X class="size-3.5" /></button>
          </div>
          <button type="button" class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13.5px] text-muted-foreground hover:text-foreground" data-testid="add-check" @click="addCheck()"><Plus class="size-4" />{{ draft.checks.length ? "Another line" : "What has to be true at the end" }}</button>
        </div>
      </div>
      <Markdown v-if="draft.rest" class="border-t pt-4" :text="draft.rest" />
      <div v-if="back !== null" ref="why" class="border border-warning/50 p-3">
        <p class="text-[13px] font-semibold">What is not right?</p>
        <GrowingText v-model="back" autofocus label="What is not right" placeholder="Who takes it up again reads this first." :rows="2" class="mt-1.5 bg-transparent text-[14px] leading-relaxed" data-testid="back-why" />
        <div class="mt-2 flex justify-end gap-2"><Button size="sm" variant="ghost" @click="back = null">Cancel</Button><Button size="sm" data-testid="back-send" @click="sendBack">Send it back</Button></div>
      </div>
    </div>
    <template #footer>
      <template v-if="draft">
        <Button size="sm" variant="ghost" aria-label="Delete the task" title="Delete the task" @click="emit('trash', draft)"><Trash2 /></Button>
        <Button v-if="talk" size="sm" variant="ghost" @click="keep(), emit('talk', talk)"><MessagesSquare />Its conversation</Button>
        <span class="flex-1" />
        <template v-if="draft.status === 'review'"><Button size="sm" variant="outline" :disabled="back !== null" data-testid="task-back" @click="back = ''"><Undo2 />Send it back</Button><Button size="sm" data-testid="task-done" @click="move('done'), close()"><Check />It is done</Button></template>
        <template v-else-if="draft.status !== 'done'">
          <Button v-if="draft.status === 'backlog' && !busy" size="sm" variant="ghost" title="Split it into smaller ones" @click="keep(), emit('split', draft)"><Split />Split</Button>
          <Button size="sm" :disabled="busy || waiting || !draft.title.trim()" data-testid="task-give" @click="give"><Sparkles />{{ name }}</Button>
        </template>
      </template>
    </template>
  </Modal>
</template>
