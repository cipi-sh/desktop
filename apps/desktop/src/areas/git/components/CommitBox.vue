<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Check } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { isMac } from "@/lib/shortcuts/platform";

import type { Repo } from "../useRepo";
import { many } from "../lib/words";

/**
 * The message and the button. With nothing staged it offers to stage
 * everything first, as that is what most small commits are.
 */
const props = defineProps<{ repo: Repo; staged: number; unstaged: number }>();

const subject = ref<HTMLInputElement | null>(null);
defineExpose({ focus: () => subject.value?.focus() });

const snapshot = computed(() => props.repo.snapshot.value);
const draft = props.repo.draft;
const last = computed(() => snapshot.value?.last ?? null);
const merging = computed(() => snapshot.value?.operation?.kind === "merge");

/** Why the last commit cannot be changed, or null when it can. */
const noAmend = computed(() => {
  if (!last.value) return "There is no commit yet";
  if (snapshot.value?.operation) return "Finish what Git is in the middle of first";
  if (snapshot.value?.pushed) return "The last commit is on the remote already, so it stays as it is";
  return null;
});
watch(noAmend, (why) => {
  if (why && draft.amend) toggleAmend();
});

let written = { subject: "", body: "" };

/** Shows the last message to change it, and gives the unfinished one back after. */
function toggleAmend(): void {
  draft.amend = !draft.amend;
  if (draft.amend) {
    written = { subject: draft.subject, body: draft.body };
    draft.subject = last.value?.subject ?? "";
    draft.body = last.value?.body ?? "";
  } else {
    draft.subject = written.subject;
    draft.body = written.body;
  }
}

const everything = computed(() => props.staged === 0 && props.unstaged > 0 && !draft.amend && !merging.value);
const busy = computed(() => ["commit", "stage_all"].includes(props.repo.busy.value ?? ""));
const why = computed(() => {
  if (!props.staged && !props.unstaged && !draft.amend && !merging.value) return "There is nothing to commit";
  if (!draft.subject.trim()) return "Write what changes first";
  return null;
});
const branch = computed(() => snapshot.value?.status.branch ?? "no branch");
const label = computed(() => {
  if (merging.value) return "Finish the merge";
  if (draft.amend) return "Amend last commit";
  if (everything.value) return "Stage all and commit";
  return props.staged ? `Commit ${many(props.staged, "file")}` : "Commit";
});

async function commit(): Promise<void> {
  if (why.value || props.repo.busy.value) return;
  const message = [draft.subject.trim(), draft.body.trim()].filter(Boolean).join("\n\n");
  if (merging.value) {
    if (await props.repo.act({ do: "continue", message })) clear();
    return;
  }
  if (everything.value && !(await props.repo.act({ do: "stage_all" }, true))) return;
  if (await props.repo.act({ do: "commit", message, amend: draft.amend })) clear();
}

function clear(): void {
  draft.subject = "";
  draft.body = "";
  draft.amend = false;
  written = { subject: "", body: "" };
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    void commit();
  }
}

// A merge comes with a message; it is offered while none is written.
watch(
  () => snapshot.value?.operation?.message,
  (message) => {
    if (!merging.value || !message || draft.subject) return;
    const [first, ...rest] = message.split("\n");
    draft.subject = first;
    draft.body = rest.join("\n").trim();
  },
  { immediate: true },
);
</script>

<template>
  <form class="shrink-0 border-t bg-card p-3" @submit.prevent="commit" @keydown="onKey">
    <div class="relative">
      <input
        ref="subject"
        v-model="draft.subject"
        type="text"
        class="h-9 w-full border border-input bg-background pl-2.5 pr-9 text-[13px] placeholder:text-faint"
        placeholder="What changes, in a few words"
        aria-label="Commit message"
        spellcheck="true"
        data-testid="commit-subject"
      />
      <span
        v-if="draft.subject.length > 50"
        class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[11px]"
        :class="draft.subject.length > 72 ? 'text-warning' : 'text-faint'"
        :title="draft.subject.length > 72 ? 'Git tools cut the first line after 72 characters' : undefined"
        >{{ 72 - draft.subject.length }}</span
      >
    </div>
    <textarea
      v-model="draft.body"
      rows="3"
      class="mt-2 block w-full resize-none border border-input bg-background px-2.5 py-2 text-[12.5px] leading-relaxed placeholder:text-faint"
      placeholder="Why, if it is not obvious"
      aria-label="Description"
    />
    <div class="mt-2.5 flex items-center gap-2">
      <label
        v-if="!merging"
        class="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-muted-foreground"
        :class="noAmend ? 'opacity-60' : 'cursor-pointer'"
        :title="noAmend ?? 'Adds the staged changes to the last commit, and changes its message'"
      >
        <input
          type="checkbox"
          class="size-3.5 shrink-0 accent-[hsl(var(--live))]"
          :checked="draft.amend"
          :disabled="Boolean(noAmend)"
          data-testid="amend"
          @change="toggleAmend"
        />
        <span class="truncate">Amend</span>
      </label>
      <Button
        type="submit"
        size="sm"
        class="ml-auto min-w-0 text-[12.5px] font-semibold"
        :disabled="Boolean(why) || Boolean(repo.busy.value)"
        :title="why ?? `${label} to ${branch} (${isMac() ? '⌘↵' : 'Ctrl+Enter'})`"
        data-testid="commit-button"
      >
        <Spinner v-if="busy" class="text-current" /><Check v-else />
        <span class="truncate">{{ label }}</span>
      </Button>
    </div>
  </form>
</template>
