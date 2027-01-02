<script lang="ts">
import { Compartment } from "@codemirror/state";

// The states outlive the editor that made them (`store.states`), so these are
// the same for every one.
const language = new Compartment();
const wrapping = new Compartment();
/** What belongs to the editor on the screen, and to the file it shows. */
const live = new Compartment();
</script>

<script setup lang="ts">
import { autocompletion, closeBrackets, closeBracketsKeymap, completeAnyWord, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from "@codemirror/commands";
import {
  bracketMatching, codeFolding, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting,
} from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import {
  crosshairCursor, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap,
  lineNumbers, rectangularSelection,
} from "@codemirror/view";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { codeHighlight, codeTheme } from "@/lib/codeTheme";

import { indentOf, languageOf, support } from "./languages";
import { wrapLines } from "./settings";
import type { CodeStore, OpenFile } from "./useCode";

/** The text of one open file. */
const props = defineProps<{ store: CodeStore; file: OpenFile; mistake: { line: number; message: string } | null }>();
const emit = defineEmits<{ save: []; move: [{ line: number; column: number; selected: string }] }>();

const host = ref<HTMLElement | null>(null);
let view: EditorView | null = null;

const wide = EditorView.theme({
  ".cm-activeLine": { backgroundColor: "hsl(var(--muted) / 0.5)" },
  ".cm-gutters": { paddingLeft: "10px" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "28px" },
});

function extensions() {
  const indent = indentOf(props.file.text);
  return [
    lineNumbers(),
    lintGutter(),
    foldGutter({ openText: "⌄", closedText: "›" }),
    codeFolding(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    rectangularSelection(),
    crosshairCursor(),
    EditorState.allowMultipleSelections.of(true),
    EditorState.tabSize.of(indent.size),
    indentUnit.of(indent.tabs ? "\t" : " ".repeat(indent.size)),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightSelectionMatches(),
    search({ top: true }),
    autocompletion(),
    EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
    syntaxHighlighting(codeHighlight),
    codeTheme,
    wide,
    language.of([]),
    wrapping.of(wrapLines.value ? EditorView.lineWrapping : []),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
    live.of([]),
  ];
}
/** Ties a state to this editor and to `path`: one kept by another editor would
 *  go on telling that one, and about the file it showed last. */
const here = (path: string): Extension => [
  Prec.highest(
    keymap.of([
      { key: "Mod-s", preventDefault: true, run: () => (emit("save"), true) },
      { key: "Mod-Shift-7", run: toggleComment },
      { key: "Alt-z", run: () => ((wrapLines.value = !wrapLines.value), true) },
    ]),
  ),
  EditorView.contentAttributes.of({ "aria-label": `Editor of ${path}`, spellcheck: "false" }),
  EditorView.updateListener.of((update) => {
    if (update.docChanged) props.store.change(path, update.state.doc.toString());
    if (update.docChanged || update.selectionSet) say();
  }),
];

function say(): void {
  if (!view) return;
  const { main } = view.state.selection;
  const line = view.state.doc.lineAt(main.head);
  emit("move", { line: line.number, column: main.head - line.from + 1, selected: view.state.sliceDoc(main.from, main.to) });
}

async function show(): Promise<void> {
  if (!view) return;
  const { file, store } = props;
  const kept = store.states.get(file.path);
  if (kept && kept.doc.toString() === file.text) view.setState(kept);
  else view.setState(EditorState.create({ doc: file.text, extensions: extensions() }));
  const path = file.path;
  view.dispatch({ effects: [live.reconfigure(here(path)), wrapping.reconfigure(wrapLines.value ? EditorView.lineWrapping : [])] });
  const found = await support(languageOf(path), path).catch(() => []);
  if (view && props.file.path === path) view.dispatch({ effects: language.reconfigure(found) });
  jump();
  say();
}

/** Goes where the file was opened for. */
function jump(): void {
  const to = props.file.goTo;
  if (!view || !to) return;
  props.file.goTo = null;
  const line = view.state.doc.line(Math.min(Math.max(1, to.line), view.state.doc.lines));
  const from = Math.min(line.from + Math.max(0, (to.column ?? 1) - 1), line.to);
  const until = Math.min(from + (to.length ?? 0), line.to);
  view.dispatch({
    selection: EditorSelection.range(from, until),
    effects: EditorView.scrollIntoView(from, { y: "center" }),
  });
  view.focus();
}

function keepState(path: string): void {
  if (view) props.store.states.set(path, view.state);
}

onMounted(() => {
  if (!host.value) return;
  view = new EditorView({ parent: host.value });
  void show().then(() => view?.focus());
});
onBeforeUnmount(() => {
  keepState(props.file.path);
  view?.destroy();
  view = null;
});
watch(
  () => [props.file.path, props.file.turn] as const,
  ([path], [before]) => {
    if (path !== before && props.store.find(before)) keepState(before);
    void show();
  },
);
watch(() => props.file.goTo, jump);
watch(wrapLines, (on) => view?.dispatch({ effects: wrapping.reconfigure(on ? EditorView.lineWrapping : []) }));
watch(
  () => props.mistake,
  (mistake) => {
    if (!view) return;
    const { doc } = view.state;
    const line = mistake ? doc.line(Math.min(mistake.line, doc.lines)) : null;
    view.dispatch(
      setDiagnostics(view.state, line && mistake ? [{ from: line.from, to: line.to, severity: "error", message: mistake.message }] : []),
    );
  },
);

defineExpose({ focus: () => view?.focus() });
</script>

<template>
  <div ref="host" class="h-full min-h-0 bg-card" data-testid="code-editor" />
</template>
