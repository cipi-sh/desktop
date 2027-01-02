<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { Minus, Plus } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";

import { gitDiff, type FileDiff, type Part, type Pick, type Repository } from "../api";
import type { Entry } from "../lib/changes";
import { diffPreferences } from "../lib/diffPreferences";
import { problemOf } from "../lib/problem";
import { useNarrow } from "@/composables/useNarrow";
import { CHANGES } from "../lib/words";
import type { Repo } from "../useRepo";
import DiffLines from "./DiffLines.vue";
import DiffOptions from "./DiffOptions.vue";
import FileMenu from "./FileMenu.vue";
import FilePath from "./FilePath.vue";

/** The changes of the selected file, with everything that can be done to them. */
const props = defineProps<{ repo: Repo; repository: Repository; entry: Entry }>();
const emit = defineEmits<{
  move: [];
  discard: [];
  discardPart: [FileDiff, Part[]];
  history: [];
  ignore: [];
  stash: [];
}>();

const root = ref<HTMLElement | null>(null);
const narrow = useNarrow(root, 720);
const diff = shallowRef<FileDiff | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

const staged = computed(() => props.entry.section === "staged");
const busy = computed(() => props.repo.busy.value !== null);
const paths = computed(() => (props.entry.file.from ? [props.entry.path, props.entry.file.from] : [props.entry.path]));
/** Parts are taken out of the very diff on screen, which must be a true one. */
const picks = computed((): Pick[] => {
  if (props.entry.change === "untracked" || diffPreferences.ignoreSpace || diff.value?.cut) return [];
  return staged.value ? ["unstage"] : ["stage", "discard"];
});

let latest = 0;
async function load(): Promise<void> {
  const mine = ++latest;
  try {
    const found = await gitDiff(
      props.repo.id,
      { of: staged.value ? "staged" : "unstaged" },
      { paths: paths.value, context: diffPreferences.context, ignore_space: diffPreferences.ignoreSpace },
    );
    if (mine !== latest) return;
    const next = found.find((d) => d.path === props.entry.path) ?? found[0] ?? null;
    // The same diff stays, with the lines chosen in it.
    if (JSON.stringify(next) !== JSON.stringify(diff.value)) diff.value = next;
    error.value = null;
  } catch (e) {
    if (mine === latest) error.value = problemOf(e).message;
  } finally {
    if (mine === latest) loading.value = false;
  }
}

watch(
  () => props.entry.key,
  () => {
    diff.value = null;
    loading.value = true;
    void load();
  },
  { immediate: true },
);
watch([props.repo.tick, () => diffPreferences.context, () => diffPreferences.ignoreSpace], () => void load());

function onPick(pick: Pick, parts: Part[]): void {
  const shown = diff.value;
  if (!shown) return;
  if (pick === "discard") {
    emit("discardPart", shown, parts);
    return;
  }
  const action = { do: "pick", paths: paths.value, pick, digest: shown.digest, context: diffPreferences.context, parts } as const;
  void props.repo.act({ ...action }, true);
}

const lines = ref<InstanceType<typeof DiffLines> | null>(null);
defineExpose({ focus: () => (lines.value?.$el as HTMLElement | undefined)?.focus() });
</script>

<template>
  <section ref="root" class="flex min-h-0 min-w-0 flex-1 flex-col bg-card" :aria-label="`Changes of ${entry.path}`">
    <header class="flex h-12 shrink-0 items-center gap-2 border-b pl-4 pr-3">
      <div class="min-w-0 flex-1">
        <FilePath :path="entry.path" :from="entry.file.from" />
        <p class="mt-px flex items-center gap-2 text-[11px] leading-tight text-muted-foreground">
          <span :class="CHANGES[entry.change].tone">{{ CHANGES[entry.change].word }}</span>
          <span v-if="diff && !diff.binary" class="font-mono tabular-nums">
            <span class="text-success">+{{ diff.added }}</span> <span class="text-destructive">−{{ diff.removed }}</span>
          </span>
          <span v-if="diff?.mode" class="font-mono">mode {{ diff.mode[0].slice(-3) }} → {{ diff.mode[1].slice(-3) }}</span>
        </p>
      </div>
      <DiffOptions :narrow="narrow" />
      <Button variant="outline" size="sm" class="px-2.5" :disabled="busy" data-testid="move-file" @click="emit('move')">
        <component :is="staged ? Minus : Plus" /> {{ staged ? "Unstage" : "Stage" }}
      </Button>
      <FileMenu
        :repository="repository"
        :entry="entry"
        :disabled="busy"
        @history="emit('history')"
        @ignore="emit('ignore')"
        @stash="emit('stash')"
        @discard="emit('discard')"
      />
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <AsyncState :loading="loading && !diff" :error="error" @retry="load">
        <DiffLines
          v-if="diff?.hunks.length"
          ref="lines"
          :diff="diff"
          :mode="narrow ? 'unified' : diffPreferences.mode"
          :picks="picks"
          :disabled="busy"
          @pick="onPick"
        />
        <div v-else class="px-6 py-10 text-center text-[13px] text-muted-foreground">
          <template v-if="entry.file.submodule">This is a repository of its own. Open it to see what changed in it.</template>
          <template v-else-if="diff?.binary">This is not a text file, so there are no lines to compare.</template>
          <template v-else-if="diffPreferences.ignoreSpace && diff">Only white space changed, and that is hidden now.</template>
          <template v-else-if="diff?.change === 'renamed'">Moved without other changes.</template>
          <template v-else-if="diff?.mode">Only the mode of the file changed.</template>
          <template v-else>There are no lines to show.</template>
        </div>
        <p v-if="diffPreferences.ignoreSpace && diff?.hunks.length" class="border-t px-4 py-3 text-xs text-muted-foreground">
          While changes of white space are hidden, only the whole file can be {{ staged ? "unstaged" : "staged" }}.
        </p>
      </AsyncState>
    </div>
  </section>
</template>
