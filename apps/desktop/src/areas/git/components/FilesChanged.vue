<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";
import { ChevronRight } from "lucide-vue-next";

import Spinner from "@/components/ui/Spinner.vue";

import { gitDiff, type CommitFile, type DiffTarget, type FileDiff } from "../api";
import { diffPreferences } from "../lib/diffPreferences";
import { problemOf } from "../lib/problem";
import { useNarrow } from "@/composables/useNarrow";
import { many } from "../lib/words";
import ChangeLetter from "./ChangeLetter.vue";
import DiffLines from "./DiffLines.vue";
import DiffOptions from "./DiffOptions.vue";
import FilePath from "./FilePath.vue";

/**
 * What a commit, a stash or a range changed: each file with its diff under it,
 * read when it comes into view.
 */
const props = defineProps<{ repo: string; target: DiffTarget; files: readonly CommitFile[] }>();

/** A file with more changed lines than this starts folded. */
const LONG = 600;

type Loaded = FileDiff | "loading" | { error: string };

const loaded = reactive(new Map<string, Loaded>());
const toggled = reactive(new Map<string, boolean>());
const root = ref<HTMLElement | null>(null);
const narrow = useNarrow(root, 720);

const total = computed(() => ({
  added: props.files.reduce((n, f) => n + f.added, 0),
  removed: props.files.reduce((n, f) => n + f.removed, 0),
}));
const isOpen = (file: CommitFile): boolean => toggled.get(file.path) ?? file.added + file.removed <= LONG;

async function load(file: CommitFile): Promise<void> {
  if (loaded.has(file.path)) return;
  loaded.set(file.path, "loading");
  const key = version;
  try {
    const paths = file.from ? [file.path, file.from] : [file.path];
    const diffs = await gitDiff(props.repo, props.target, {
      paths,
      context: diffPreferences.context,
      ignore_space: diffPreferences.ignoreSpace,
    });
    if (key !== version) return;
    const diff = diffs.find((d) => d.path === file.path);
    loaded.set(file.path, diff ?? { error: "Only white space changed." });
  } catch (e) {
    if (key === version) loaded.set(file.path, { error: problemOf(e).message });
  }
}

let version = 0;
watch(
  () => [props.repo, JSON.stringify(props.target), diffPreferences.context, diffPreferences.ignoreSpace] as const,
  ([repo, target], [oldRepo, oldTarget]) => {
    version += 1;
    loaded.clear();
    if (repo !== oldRepo || target !== oldTarget) toggled.clear();
    watchFiles();
  },
);

// Reading every diff of a big commit at once would keep git busy for a minute.
const observer =
  typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const file = props.files.find((f) => f.path === (entry.target as HTMLElement).dataset.path);
            if (entry.isIntersecting && file && isOpen(file)) void load(file);
          }
        },
        { rootMargin: "400px" },
      );
const elements = new Map<string, HTMLElement>();

function attach(file: CommitFile, element: unknown): void {
  const known = elements.get(file.path);
  if (element instanceof HTMLElement) {
    if (known === element) return;
    elements.set(file.path, element);
    if (observer) observer.observe(element);
    else if (isOpen(file)) void load(file);
  } else if (known) {
    observer?.unobserve(known);
    elements.delete(file.path);
  }
}

function watchFiles(): void {
  for (const [path, element] of elements) {
    observer?.unobserve(element);
    observer?.observe(element);
    const file = props.files.find((f) => f.path === path);
    if (!observer && file && isOpen(file)) void load(file);
  }
}

onBeforeUnmount(() => observer?.disconnect());

function toggle(file: CommitFile): void {
  const open = !isOpen(file);
  toggled.set(file.path, open);
  if (open) void load(file);
}

function jump(path: string): void {
  elements.get(path)?.scrollIntoView({ block: "start" });
}

const diffIn = (file: CommitFile): FileDiff | null => {
  const found = loaded.get(file.path);
  return found && found !== "loading" && "hunks" in found ? found : null;
};
const errorIn = (file: CommitFile): string | null => {
  const found = loaded.get(file.path);
  return found && found !== "loading" && "error" in found ? found.error : null;
};
</script>

<template>
  <div ref="root" class="min-w-0">
    <div class="flex items-center gap-3 px-6 py-2.5">
      <p class="min-w-0 flex-1 text-[13px]">
        <span class="font-semibold">{{ many(files.length, "file") }}</span>
        <span class="ml-2 font-mono text-xs text-success">+{{ total.added.toLocaleString("en-US") }}</span>
        <span class="ml-1.5 font-mono text-xs text-destructive">−{{ total.removed.toLocaleString("en-US") }}</span>
      </p>
      <DiffOptions :narrow="narrow" />
    </div>

    <ul v-if="files.length > 1" class="max-h-[230px] overflow-y-auto border-y bg-background py-1.5" aria-label="Changed files">
      <li v-for="file in files" :key="file.path">
        <button
          type="button"
          class="flex h-7 w-full items-center gap-2 px-6 text-left hover:bg-secondary focus-visible:outline-offset-[-2px]"
          @click="jump(file.path)"
        >
          <ChangeLetter :change="file.change" />
          <FilePath :path="file.path" :from="file.from" class="flex-1" />
          <span v-if="!file.binary" class="shrink-0 font-mono text-[11px] tabular-nums">
            <span class="text-success">+{{ file.added }}</span>
            <span class="ml-1.5 text-destructive">−{{ file.removed }}</span>
          </span>
        </button>
      </li>
    </ul>

    <section
      v-for="file in files"
      :key="file.path"
      :ref="(el) => attach(file, el)"
      :data-path="file.path"
      class="border-b"
      :aria-label="file.path"
    >
      <h4>
        <button
          type="button"
          class="flex h-10 w-full items-center gap-2 bg-card px-4 text-left hover:bg-secondary focus-visible:outline-offset-[-2px]"
          :aria-expanded="isOpen(file)"
          @click="toggle(file)"
        >
          <ChevronRight class="size-3.5 shrink-0 text-faint transition-transform" :class="isOpen(file) && 'rotate-90'" />
          <ChangeLetter :change="file.change" />
          <FilePath :path="file.path" :from="file.from" class="flex-1" />
          <span v-if="!file.binary" class="shrink-0 font-mono text-[11px] tabular-nums">
            <span class="text-success">+{{ file.added }}</span>
            <span class="ml-1.5 text-destructive">−{{ file.removed }}</span>
          </span>
        </button>
      </h4>
      <div v-if="isOpen(file)" class="border-t">
        <DiffLines
          v-if="diffIn(file)?.hunks.length"
          :diff="diffIn(file)!"
          :mode="narrow ? 'unified' : diffPreferences.mode"
        />
        <p v-else-if="diffIn(file) || errorIn(file)" class="px-6 py-4 text-[13px] text-muted-foreground">
          <template v-if="errorIn(file)">{{ errorIn(file) }}</template>
          <template v-else-if="file.binary">This is not a text file, so there are no lines to compare.</template>
          <template v-else-if="file.change === 'renamed'">Moved without other changes.</template>
          <template v-else>There are no lines to show: the file is empty, or only its mode changed.</template>
        </p>
        <div v-else class="flex h-16 items-center justify-center"><Spinner class="size-4" /></div>
      </div>
    </section>
  </div>
</template>
