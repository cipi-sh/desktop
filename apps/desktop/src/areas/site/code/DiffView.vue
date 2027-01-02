<script setup lang="ts">
import { syntaxHighlighting } from "@codemirror/language";
import { unifiedMergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { codeHighlight, codeTheme } from "@/lib/codeTheme";

import { languageOf, support } from "./languages";
import { wrapLines } from "./settings";

/** What a file was and what it is now, one above the other. Only to read. */
const props = defineProps<{ path: string; before: string; after: string; small?: boolean }>();

const host = ref<HTMLElement | null>(null);
let view: EditorView | null = null;
let turn = 0;

/** A few lines are shown from where they start, so that they fit. */
function sides(): { before: string; after: string } {
  const { before, after, small } = props;
  if (!small) return { before, after };
  const starts = `${before}\n${after}`.split("\n").filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0);
  const least = starts.length ? Math.min(...starts) : 0;
  const cut = (text: string): string => text.replace(/\n$/, "").split("\n").map((l) => l.slice(least)).join("\n");
  return { before: cut(before), after: cut(after) };
}

async function show(): Promise<void> {
  const mine = ++turn;
  const found = await support(languageOf(props.path), props.path).catch(() => []);
  if (mine !== turn || !host.value) return;
  view?.destroy();
  const text = sides();
  view = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: text.after,
      extensions: [
        props.small ? [] : lineNumbers(),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        wrapLines.value ? EditorView.lineWrapping : [],
        syntaxHighlighting(codeHighlight),
        codeTheme,
        found,
        unifiedMergeView({
          original: text.before, mergeControls: false, gutter: true, highlightChanges: true,
          collapseUnchanged: { margin: 3, minSize: 6 }, syntaxHighlightDeletions: true,
        }),
        EditorView.contentAttributes.of({ "aria-label": `Changes to ${props.path}` }),
        props.small ? EditorView.theme({ "&": { fontSize: "11.5px" }, ".cm-content": { padding: "4px 0" } }) : [],
      ],
    }),
  });
}
onMounted(show);
watch(() => [props.path, props.before, props.after], show);
onBeforeUnmount(() => {
  turn += 1;
  view?.destroy();
});
</script>

<template>
  <div ref="host" class="change-view min-h-0 bg-card" :class="small ? 'max-h-72 overflow-auto' : 'h-full'" />
</template>

<style>
.change-view .cm-changedLine { background: hsl(var(--success) / 0.1) !important; }
.change-view .cm-changedText { background: hsl(var(--success) / 0.22) !important; }
.change-view .cm-deletedChunk { background: hsl(var(--destructive) / 0.08) !important; padding-left: 10px; }
.change-view .cm-deletedChunk .cm-deletedText { background: hsl(var(--destructive) / 0.2) !important; }
.change-view .cm-changedLineGutter { background: hsl(var(--success)) !important; }
.change-view .cm-deletedLineGutter { background: hsl(var(--destructive)) !important; }
.change-view .cm-collapsedLines { background: hsl(var(--muted)) !important; color: hsl(var(--faint)) !important; font-size: 11px; padding: 2px 12px; }
</style>
