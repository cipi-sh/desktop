<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { Check, FileCode2, RotateCcw } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";

import { gitConflict, type Block, type Choice, type Repository } from "../api";
import type { Entry } from "../lib/changes";
import { openEditor } from "../lib/open";
import { problemOf } from "../lib/problem";
import { conflictText, many, sideNames, sidesOf } from "../lib/words";
import type { Repo } from "../useRepo";
import FilePath from "./FilePath.vue";

/**
 * A file two sides changed. Each conflict is settled where it is, by the names
 * of the branches rather than git's "ours" and "theirs"; what needs more than a
 * choice is edited in the editor and marked as settled here.
 */
const props = defineProps<{ repo: Repo; repository: Repository; entry: Entry }>();

const blocks = shallowRef<Block[]>([]);
const digest = ref("");
const choices = ref<Choice[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);

const kind = computed(() => props.entry.file.conflict ?? "both_modified");
const names = computed(() => sideNames(props.repo.snapshot.value?.operation ?? null));
const sides = computed(() => sidesOf(kind.value));
const busy = computed(() => props.repo.busy.value !== null);
const conflicts = computed(() => blocks.value.filter((b) => b.kind === "differs").length);
const settled = computed(() => choices.value.filter((c) => c !== "later").length);

let latest = 0;
async function load(): Promise<void> {
  const mine = ++latest;
  try {
    const found = await gitConflict(props.repo.id, props.entry.path);
    if (mine !== latest || found.digest === digest.value) return;
    blocks.value = found.blocks;
    digest.value = found.digest;
    choices.value = found.blocks.filter((b) => b.kind === "differs").map(() => "later");
    error.value = null;
  } catch (e) {
    if (mine !== latest) return;
    // One side deleted the file: there is nothing to read, and it can still be settled.
    blocks.value = [];
    error.value = sides.value.ours && sides.value.theirs ? problemOf(e).message : null;
  } finally {
    if (mine === latest) loading.value = false;
  }
}
watch(
  () => props.entry.key,
  () => {
    digest.value = "";
    blocks.value = [];
    loading.value = true;
    void load();
  },
  { immediate: true },
);
watch(props.repo.tick, () => void load());

const resolve = (side: "ours" | "theirs" | "as_it_is"): void =>
  void props.repo.act({ do: "resolve", path: props.entry.path, side });

const save = (): void =>
  void props.repo.act({ do: "resolve_blocks", path: props.entry.path, digest: digest.value, choices: choices.value });

/** Which conflict a block is, counted from 0. */
const numberOf = (index: number): number => blocks.value.slice(0, index).filter((b) => b.kind === "differs").length;

function choose(index: number, choice: Choice): void {
  const at = numberOf(index);
  choices.value = choices.value.map((c, i) => (i === at ? (c === choice ? "later" : choice) : c));
}
const chosen = (index: number): Choice => choices.value[numberOf(index)] ?? "later";
const takes = (index: number, side: "ours" | "theirs"): boolean =>
  [side, "both", "both_reversed"].includes(chosen(index));

/** The lines around a conflict: enough to know where one is. */
const AROUND = 4;
function around(lines: string[], index: number): (string | null)[] {
  const head = index === 0 ? [] : lines.slice(0, AROUND);
  const tail = index === blocks.value.length - 1 ? [] : lines.slice(-AROUND);
  if (lines.length <= AROUND * 2 + 1) return lines;
  return [...head, null, ...tail];
}
</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-1 flex-col bg-card" :aria-label="`Conflicts in ${entry.path}`">
    <header class="shrink-0 border-b px-4 py-3">
      <div class="flex items-center gap-2">
        <FilePath :path="entry.path" class="flex-1" />
        <Button variant="outline" size="sm" class="px-2.5" @click="openEditor(repository, entry.path)">
          <FileCode2 /> Edit
        </Button>
        <Button
          v-if="sides.ours && sides.theirs"
          variant="outline"
          size="sm"
          class="px-2.5"
          :disabled="busy"
          title="When you resolved it in your editor"
          data-testid="mark-settled"
          @click="resolve('as_it_is')"
        >
          <Check /> Mark as settled
        </Button>
      </div>
      <p class="mt-1 text-[12.5px] text-muted-foreground">
        {{ conflictText(kind, names.ours, names.theirs) }}
        <template v-if="conflicts > 1">There are {{ conflicts }} such places.</template>
      </p>
      <div class="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px]">
        <span class="text-muted-foreground">{{ sides.ours && sides.theirs ? "Whole file:" : "Decide:" }}</span>
        <Button variant="secondary" size="sm" :disabled="busy" data-testid="take-ours" @click="resolve('ours')">
          {{ sides.ours ? (sides.theirs ? `Take ${names.ours}` : "Keep the file") : "Delete the file" }}
        </Button>
        <Button variant="secondary" size="sm" :disabled="busy" data-testid="take-theirs" @click="resolve('theirs')">
          {{ sides.theirs ? (sides.ours ? `Take ${names.theirs}` : "Keep the file") : "Delete the file" }}
        </Button>
      </div>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto font-mono text-[12px] leading-[19px] [font-feature-settings:normal] [font-variant-ligatures:none]">
      <AsyncState :loading="loading" :error="error" @retry="load">
        <template v-for="(block, index) in blocks" :key="index">
          <div v-if="block.kind === 'same'" class="py-1 text-muted-foreground">
            <template v-for="(line, i) in around(block.lines, index)" :key="i">
              <p v-if="line === null" class="select-none px-4 py-0.5 font-sans text-[11px] text-faint">
                {{ many(block.lines.length - (index && index < blocks.length - 1 ? 2 : 1) * AROUND, "line") }} without conflicts
              </p>
              <p v-else class="whitespace-pre-wrap px-4 [overflow-wrap:anywhere]">{{ line || " " }}</p>
            </template>
          </div>

          <div
            v-else
            class="border-y"
            role="group"
            :aria-label="`Conflict ${numberOf(index) + 1} of ${conflicts}`"
            data-testid="conflict"
          >
            <div class="flex h-9 items-center gap-2 bg-muted px-4 font-sans text-[12px]">
              <span class="size-2 shrink-0" :class="chosen(index) === 'later' ? 'bg-destructive' : 'bg-live'" />
              <span class="min-w-0 flex-1 truncate font-medium">Conflict {{ numberOf(index) + 1 }} of {{ conflicts }}</span>
              <Button
                v-for="both in ['both', 'both_reversed'] as const"
                :key="both"
                variant="ghost"
                size="sm"
                class="h-6 px-2 text-[11.5px]"
                :class="chosen(index) === both && 'bg-selected text-brand'"
                :aria-pressed="chosen(index) === both"
                @click="choose(index, both)"
              >
                {{ both === "both" ? "Both" : "Both, second first" }}
              </Button>
            </div>
            <div
              v-for="side in ['ours', 'theirs'] as const"
              :key="side"
              class="border-t transition-opacity"
              :class="chosen(index) !== 'later' && !takes(index, side) && 'opacity-45'"
            >
              <button
                type="button"
                class="flex h-8 w-full items-center gap-2 border-l-[3px] px-[13px] text-left font-sans text-[12px] hover:bg-secondary"
                :class="takes(index, side) ? 'border-live bg-selected font-semibold' : 'border-transparent'"
                :aria-pressed="takes(index, side)"
                @click="choose(index, side)"
              >
                <span class="min-w-0 flex-1 truncate">{{ names[side] }}</span>
                <span class="shrink-0 text-[11.5px] text-muted-foreground">
                  {{ takes(index, side) ? "Taken" : "Take this" }}
                </span>
              </button>
              <div class="py-1" :class="side === 'ours' ? 'bg-info/[0.07]' : 'bg-warning/[0.07]'">
                <p v-if="!block[side].length" class="px-4 font-sans text-[12px] italic text-faint">These lines are not there.</p>
                <p v-for="(line, i) in block[side]" :key="i" class="whitespace-pre-wrap px-4 [overflow-wrap:anywhere]">{{ line || " " }}</p>
              </div>
            </div>
          </div>
        </template>
        <p v-if="!conflicts && !loading" class="px-6 py-10 text-center font-sans text-[13px] text-muted-foreground">
          {{
            sides.ours && sides.theirs
              ? "No conflict marks are left in this file. Mark it as settled when it is right."
              : "Choose above whether the file stays."
          }}
        </p>
      </AsyncState>
    </div>

    <footer v-if="conflicts" class="flex h-14 shrink-0 items-center gap-3 border-t bg-background px-4">
      <p class="min-w-0 flex-1 text-[12.5px] text-muted-foreground">{{ settled }} of {{ conflicts }} decided</p>
      <Button
        v-if="settled"
        variant="ghost"
        size="sm"
        @click="choices = choices.map(() => 'later')"
      >
        <RotateCcw /> Start over
      </Button>
      <Button size="sm" :disabled="settled < conflicts || busy" data-testid="save-conflicts" @click="save">
        <Check /> Settle this file
      </Button>
    </footer>
  </section>
</template>
