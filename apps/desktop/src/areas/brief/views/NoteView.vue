<script setup lang="ts">
import { computed, ref } from "vue";

import Markdown from "@/components/markdown/Markdown.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { titled, withTitle } from "../lib/files";
import ConflictBar from "../ui/ConflictBar.vue";
import GrowingText from "../ui/GrowingText.vue";
import { useText } from "../useText";

/** A thought, to write or to read. */
const props = defineProps<{ site: string; path: string; fresh?: boolean }>();
const emit = defineEmits<{ open: [path: string] }>();

const file = useText(props.site, props.path);
const parts = computed(() => titled(file.text.value));
const title = computed({ get: () => parts.value.title, set: (now) => void (file.text.value = withTitle(now.replace(/\n/g, " "), parts.value.body)) });
// What is being typed keeps its last empty lines: a file does not.
const typed = ref<string | null>(null);
const body = computed({
  get: () => (typed.value !== null && typed.value.trimEnd() === parts.value.body.trimEnd() ? typed.value : parts.value.body.trimEnd()),
  set: (now) => {
    typed.value = now;
    file.text.value = parts.value.title ? withTitle(parts.value.title, now) : now;
  },
});
const way = ref<"write" | "read">("write");
const link = (href: string): void => emit("open", href.replace(/^(\.\.\/|\.\/|\.brief\/)+/, ""));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="brief-note">
    <ConflictBar v-if="file.conflict.value" what="note" @theirs="file.takeTheirs" @mine="file.keepMine" />
    <EmptyState v-if="file.state.value === 'gone'" page title="This note is not here any more" :description="file.error.value"><slot name="back" /></EmptyState>
    <div v-else-if="file.state.value === 'ready'" class="scrollbar-slim min-h-0 flex-1 overflow-y-auto bg-card">
      <article class="mx-auto max-w-[760px] px-8 pb-24 pt-7">
        <div class="mb-3 flex items-center gap-3">
          <SegmentedControl v-model="way" :options="[{ value: 'write', label: 'Write' }, { value: 'read', label: 'Read' }]" aria-label="Write or read" /><span class="text-xs" :class="file.error.value ? 'text-destructive' : 'text-faint'">{{ file.error.value || (file.saved.value ? "Saved" : "Saving…") }}</span>
          <span class="flex-1" /><slot name="actions" />
        </div>
        <template v-if="way === 'write'">
          <GrowingText v-model="title" one-line label="Title" placeholder="Title" class="bg-transparent text-[24px] font-bold leading-snug" />
          <GrowingText v-model="body" :autofocus="fresh" label="Note" placeholder="Write. Lists, **bold** and [links](https://…) are Markdown." :rows="12" class="mt-3 bg-transparent text-[15px] leading-[1.7]" data-testid="note-text" />
        </template>
        <template v-else>
          <h2 class="text-[24px] font-bold leading-snug">{{ title || "Untitled" }}</h2>
          <Markdown class="mt-3 !text-[15px] !leading-[1.7]" :text="parts.body" @link="link" />
        </template>
      </article>
    </div>
    <div v-else class="flex-1" />
    <slot name="foot" />
  </div>
</template>
