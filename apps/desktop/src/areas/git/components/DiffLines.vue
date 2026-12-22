<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Minus, Plus, Undo2 } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";

import type { FileDiff, Part, Pick } from "../api";
import {
  changedLines,
  countSelected,
  NOTHING,
  numberLines,
  pairLines,
  partsOf,
  selectLines,
  wordChanges,
  type NumberedLine,
  type Selection,
} from "../lib/diff";
import type { DiffMode } from "../lib/diffPreferences";
import { familyOf, highlight, pieces, type Piece } from "../lib/highlight";
import { many } from "../lib/words";

/**
 * The changes of one file. Without `picks` it is only read. With them, a hunk
 * or the lines chosen in it can be staged, unstaged or discarded: lines are
 * chosen on their numbers, by click, by dragging, or with the keys.
 */
const props = withDefaults(
  defineProps<{ diff: FileDiff; mode: DiffMode; picks?: readonly Pick[]; disabled?: boolean }>(),
  { picks: () => [], disabled: false },
);
const emit = defineEmits<{ pick: [Pick, Part[]] }>();

/** Lines drawn at first; a bigger diff is drawn when asked for. */
const FIRST = 1200;

const selection = ref<Selection>(NOTHING);
const cursor = ref(-1);
const limit = ref(FIRST);

watch(
  () => props.diff.digest + props.diff.path,
  () => {
    selection.value = NOTHING;
    cursor.value = -1;
    limit.value = FIRST;
  },
);

const canPick = computed(() => props.picks.length > 0);
const family = computed(() => familyOf(props.diff.path));

const hunks = computed(() => {
  let room = limit.value;
  return props.diff.hunks.flatMap((hunk, index) => {
    if (room <= 0) return [];
    room -= hunk.lines.length;
    const lines = numberLines(hunk);
    const marks = wordChanges(lines);
    const text = new Map<number, Piece[]>(
      lines.map((line) => [line.index, pieces(highlight(line.text, family.value), marks.get(line.index))]),
    );
    return [{ index, hunk, lines, rows: pairLines(lines), text }];
  });
});
const hidden = computed(() => {
  const all = props.diff.hunks.reduce((n, h) => n + h.lines.length, 0);
  return all - hunks.value.reduce((n, h) => n + h.lines.length, 0);
});

const steps = computed(() => (canPick.value ? changedLines(props.diff) : []));
const isAt = (hunk: number, line: number): boolean => {
  const at = steps.value[cursor.value];
  return at?.hunk === hunk && at.line === line;
};
const isChosen = (hunk: number, line: number): boolean => selection.value.get(hunk)?.has(line) ?? false;

let drag: { hunk: number; from: number; chosen: boolean; before: Selection } | null = null;

function press(event: MouseEvent, hunk: number, line: NumberedLine): void {
  if (!canPick.value || line.kind === "context" || event.button !== 0) return;
  event.preventDefault();
  root.value?.focus({ preventScroll: true });
  const at = steps.value[cursor.value];
  const from = event.shiftKey && at?.hunk === hunk ? at.line : line.index;
  const chosen = event.shiftKey || !isChosen(hunk, line.index);
  drag = { hunk, from, chosen, before: selection.value };
  selection.value = selectLines(props.diff, selection.value, hunk, from, line.index, chosen);
  cursor.value = steps.value.findIndex((s) => s.hunk === hunk && s.line === line.index);
  globalThis.addEventListener("mouseup", () => (drag = null), { once: true });
}

function over(hunk: number, line: NumberedLine): void {
  if (!drag || drag.hunk !== hunk) return;
  selection.value = selectLines(props.diff, drag.before, hunk, drag.from, line.index, drag.chosen);
}

const root = ref<HTMLElement | null>(null);

function move(by: number, extend: boolean): void {
  const next = Math.min(steps.value.length - 1, Math.max(0, cursor.value + by));
  const to = steps.value[next];
  if (!to) return;
  const from = steps.value[cursor.value];
  if (extend && from?.hunk === to.hunk) {
    selection.value = selectLines(props.diff, selection.value, to.hunk, from.line, to.line, true);
  }
  cursor.value = next;
  root.value?.querySelector(`[data-line="${to.hunk}:${to.line}"]`)?.scrollIntoView({ block: "nearest" });
}

function onKey(event: KeyboardEvent): void {
  if (!canPick.value || event.metaKey || event.ctrlKey || event.altKey || event.target !== root.value) return;
  const at = steps.value[cursor.value];
  if (event.key === "ArrowDown") move(1, event.shiftKey);
  else if (event.key === "ArrowUp") move(-1, event.shiftKey);
  else if (event.key === " " && at) {
    selection.value = selectLines(props.diff, selection.value, at.hunk, at.line, at.line, !isChosen(at.hunk, at.line));
  } else if (event.key === "Enter" && !props.disabled && (at || selection.value.size)) {
    emit("pick", props.picks[0], selection.value.size ? partsOf(selection.value) : partsOf(selection.value, at.hunk));
  } else if (event.key === "Escape" && selection.value.size) selection.value = NOTHING;
  else return;
  event.preventDefault();
  event.stopPropagation();
}

const WORDS: Record<Pick, { word: string; icon: typeof Plus }> = {
  stage: { word: "Stage", icon: Plus },
  unstage: { word: "Unstage", icon: Minus },
  discard: { word: "Discard", icon: Undo2 },
};

function label(pick: Pick, hunk: number): string {
  const count = countSelected(selection.value, hunk);
  return `${WORDS[pick].word} ${count ? many(count, "line") : "hunk"}`;
}

const TONES = {
  context: { row: "", gutter: "text-faint", sign: " ", mark: "" },
  added: { row: "bg-live/10", gutter: "bg-live/15 text-muted-foreground", sign: "+", mark: "bg-live/35" },
  removed: {
    row: "bg-destructive/[0.08]",
    gutter: "bg-destructive/[0.14] text-muted-foreground",
    sign: "−",
    mark: "bg-destructive/25",
  },
};
const COLOURS = {
  comment: "text-faint",
  string: "text-success",
  number: "text-warning",
  keyword: "text-info",
  plain: "",
};

function gutter(hunk: number, line: NumberedLine): string[] {
  const chosen = isChosen(hunk, line.index);
  return [
    chosen ? "bg-live text-primary-foreground" : TONES[line.kind].gutter,
    canPick.value && line.kind !== "context" ? (chosen ? "cursor-pointer" : "cursor-pointer hover:bg-live/40") : "",
  ];
}
</script>

<template>
  <div
    ref="root"
    class="min-w-0 font-mono text-[12px] leading-[19px] [font-feature-settings:normal] [font-variant-ligatures:none]"
    :tabindex="canPick ? 0 : undefined"
    :role="canPick ? 'group' : undefined"
    :aria-label="canPick ? `Changes of ${diff.path}. Arrow keys move between changed lines, space chooses one, Enter stages.` : undefined"
    data-testid="diff-lines"
    @keydown="onKey"
  >
    <section v-for="{ index, hunk, lines, rows, text } in hunks" :key="index" class="border-b last:border-b-0">
      <header
        class="sticky top-0 z-[1] flex h-8 items-center gap-3 border-b bg-muted px-3 font-sans text-[11.5px] text-muted-foreground"
      >
        <span class="shrink-0 font-mono text-[11px]">
          {{ hunk.new_lines ? `Line ${hunk.new_start}` : `After line ${hunk.new_start}` }}
        </span>
        <span class="min-w-0 flex-1 truncate font-mono text-[11px] text-faint">{{ hunk.heading }}</span>
        <Button
          v-for="pick in picks.slice().reverse()"
          :key="pick"
          variant="ghost"
          size="sm"
          class="h-6 gap-1 px-2 text-[11.5px] [&_svg]:size-3"
          :class="pick === 'discard' ? 'hover:bg-destructive/10 hover:text-destructive' : 'text-foreground'"
          :disabled="disabled"
          :data-testid="`${pick}-hunk`"
          @click="emit('pick', pick, partsOf(selection, index))"
        >
          <component :is="WORDS[pick].icon" aria-hidden="true" /> {{ label(pick, index) }}
        </Button>
      </header>

      <template v-if="mode === 'unified'">
        <div
          v-for="line in lines"
          :key="line.index"
          class="grid grid-cols-[2.75rem_2.75rem_1.25rem_minmax(0,1fr)]"
          :class="[TONES[line.kind].row, isAt(index, line.index) && 'outline outline-1 -outline-offset-1 outline-ring']"
          :data-line="`${index}:${line.index}`"
          @mouseenter="over(index, line)"
        >
          <span
            v-for="(number, side) in [line.old, line.new]"
            :key="side"
            class="select-none pr-2 text-right text-[11px] tabular-nums"
            :class="gutter(index, line)"
            :data-testid="side === 0 ? 'gutter' : undefined"
            @mousedown="press($event, index, line)"
            >{{ number ?? "" }}</span
          >
          <span class="select-none text-center text-faint" :aria-label="line.kind === 'context' ? undefined : line.kind">{{
            TONES[line.kind].sign
          }}</span>
          <code class="whitespace-pre-wrap pr-3 [overflow-wrap:anywhere]"
            ><span
              v-for="(piece, i) in text.get(line.index)"
              :key="i"
              :class="[COLOURS[piece.kind], piece.changed && TONES[line.kind].mark]"
              >{{ piece.text }}</span
            ><span v-if="line.unended" class="ml-2 select-none text-[11px] text-faint">no line end</span></code
          >
        </div>
      </template>

      <template v-else>
        <div v-for="(row, r) in rows" :key="r" class="grid grid-cols-2">
          <template v-for="(line, side) in [row.left, row.right]" :key="side">
            <div
              v-if="line"
              class="grid min-w-0 grid-cols-[2.75rem_1.25rem_minmax(0,1fr)]"
              :class="[
                TONES[line.kind].row,
                side === 0 && 'border-r',
                line.kind !== 'context' && isAt(index, line.index) && 'outline outline-1 -outline-offset-1 outline-ring',
              ]"
              :data-line="line.kind === 'context' ? undefined : `${index}:${line.index}`"
              @mouseenter="over(index, line)"
            >
              <span
                class="select-none pr-2 text-right text-[11px] tabular-nums"
                :class="gutter(index, line)"
                @mousedown="press($event, index, line)"
                >{{ side === 0 ? line.old : line.new }}</span
              >
              <span class="select-none text-center text-faint">{{ TONES[line.kind].sign }}</span>
              <code class="whitespace-pre-wrap pr-3 [overflow-wrap:anywhere]"
                ><span
                  v-for="(piece, i) in text.get(line.index)"
                  :key="i"
                  :class="[COLOURS[piece.kind], piece.changed && TONES[line.kind].mark]"
                  >{{ piece.text }}</span
                ><span v-if="line.unended" class="ml-2 select-none text-[11px] text-faint">no line end</span></code
              >
            </div>
            <div v-else class="bg-muted/60" :class="side === 0 && 'border-r'" />
          </template>
        </div>
      </template>
    </section>

    <button
      v-if="hidden > 0"
      type="button"
      class="flex h-10 w-full items-center justify-center bg-muted font-sans text-xs font-medium hover:bg-secondary"
      @click="limit += 4 * FIRST"
    >
      Show {{ many(hidden, "more line") }}
    </button>
    <p v-if="diff.cut" class="px-4 py-3 font-sans text-xs text-muted-foreground">
      This file changed too much to show it all. Open it in your editor to see the rest.
    </p>
  </div>
</template>
