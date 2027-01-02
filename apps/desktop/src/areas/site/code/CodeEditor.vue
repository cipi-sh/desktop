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
import { closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching, codeFolding, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting,
} from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import { diff } from "@codemirror/merge";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorSelection, EditorState, type ChangeSpec, type Extension } from "@codemirror/state";
import {
  drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap,
  lineNumbers, rectangularSelection,
} from "@codemirror/view";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { codeHighlight, codeTheme } from "@/lib/codeTheme";

import { assist, askHint, showCard, type Assistant } from "./assist";
import { indentOf, languageOf, support } from "./languages";
import { wrapLines } from "./settings";
import type { CodeStore, OpenFile } from "./useCode";

/** The text of one open file. */
const props = defineProps<{ store: CodeStore; file: OpenFile; mistake: { line: number; message: string } | null; assistant: Assistant }>();
const emit = defineEmits<{ move: [{ path: string; line: number; column: number; selected: string }] }>();

const host = ref<HTMLElement | null>(null);
let view: EditorView | null = null;
/** The file the editor holds now. */
let shown = "";

const wide = EditorView.theme({
  ".cm-activeLine": { backgroundColor: "hsl(var(--muted) / 0.5)" },
  // What is scrolled sideways goes under the numbers, and not through them.
  ".cm-gutters": { paddingLeft: "10px", backgroundColor: "hsl(var(--card))" },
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
    // ⌥ adds a cursor and ⇧⌥ takes a column, as ⌘ follows a name.
    rectangularSelection({ eventFilter: (e) => e.altKey && e.shiftKey && e.button === 0 }),
    EditorView.clickAddsSelectionRange.of((e) => e.altKey && !e.shiftKey),
    EditorState.allowMultipleSelections.of(true),
    EditorState.tabSize.of(indent.size),
    indentUnit.of(indent.tabs ? "\t" : " ".repeat(indent.size)),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightSelectionMatches(),
    search({ top: true }),
    syntaxHighlighting(codeHighlight),
    // The first one wins.
    wide,
    codeTheme,
    language.of([]),
    wrapping.of(wrapLines.value ? EditorView.lineWrapping : []),
    // Most keys are in `commands.ts`, which is asked before these.
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
    live.of([]),
  ];
}
/** Ties a state to this editor and to `path`: one kept by another editor would
 *  go on telling that one, and about the file it showed last. */
const here = (path: string): Extension => [
  assist(props.assistant),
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
  emit("move", { path: shown, line: line.number, column: main.head - line.from + 1, selected: view.state.sliceDoc(main.from, main.to) });
}

/** What makes one text the other, so that the cursor stays where it is and
 *  undoing goes back before it. */
function between(before: string, after: string): ChangeSpec[] {
  if (before.length + after.length > 600_000) return [{ from: 0, to: before.length, insert: after }];
  return diff(before, after).map((c) => ({ from: c.fromA, to: c.toA, insert: after.slice(c.fromB, c.toB) }));
}

async function show(): Promise<void> {
  if (!view) return;
  const { file, store } = props;
  const kept = shown === file.path ? view.state : store.states.get(file.path);
  if (!kept) view.setState(EditorState.create({ doc: file.text, extensions: extensions() }));
  else if (kept !== view.state) view.setState(kept);
  const { path } = file;
  shown = path;
  view.dispatch({ effects: [live.reconfigure(here(path)), wrapping.reconfigure(wrapLines.value ? EditorView.lineWrapping : [])] });
  const text = view.state.doc.toString();
  if (text !== file.text) view.dispatch({ changes: between(text, file.text), userEvent: "input.outside" });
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
  // From the start of the line, unless the place is further than that.
  view.scrollDOM.scrollLeft = 0;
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
    // With another name it is still the same file.
    if (path !== before && shown === before && !props.store.find(before) && props.store.states.has(path)) shown = path;
    if (path !== before && props.store.find(before)) keepState(before);
    void show();
    // From a tab the keys go on in its text.
    if (path !== before && (document.activeElement === document.body || document.activeElement?.closest("[role=tab]"))) view?.focus();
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

/** Where the cursor is on the screen, for what opens beside it. */
function spot(): { left: number; top: number; bottom: number } | null {
  return view?.coordsAtPos(view.state.selection.main.head) ?? null;
}
/** What is selected, as lines and columns from 1. */
function selected(): { from: [number, number]; to: [number, number] } | null {
  if (!view) return null;
  const { doc, selection } = view.state;
  const at = (pos: number): [number, number] => [doc.lineAt(pos).number, pos - doc.lineAt(pos).from + 1];
  return { from: at(selection.main.from), to: at(selection.main.to) };
}
/** A click with the other button is about what is under it. */
function point(event: MouseEvent): void {
  const pos = view?.posAtCoords({ x: event.clientX, y: event.clientY }) ?? null;
  if (!view || pos === null) return;
  const inside = view.state.selection.ranges.some((r) => !r.empty && pos >= r.from && pos <= r.to);
  if (!inside) view.dispatch({ selection: { anchor: pos } });
  view.focus();
}

defineExpose({
  focus: () => view?.focus(),
  view: () => view,
  spot,
  selected,
  hover: () => view && void showCard(view, props.assistant),
  parameters: () => view && void askHint(view, props.assistant),
});
</script>

<template>
  <div ref="host" class="h-full min-h-0 bg-card" data-testid="code-editor" @contextmenu="point" />
</template>
