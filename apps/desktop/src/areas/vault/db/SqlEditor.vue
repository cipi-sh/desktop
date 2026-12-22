<script lang="ts">
/** What an editor held when it was last on screen, to undo further back. */
const kept = new Map<string, unknown>();
</script>

<script setup lang="ts">
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { MariaSQL, MySQL, PostgreSQL, sql, SQLite, type SQLNamespace } from "@codemirror/lang-sql";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderText,
  type DecorationSet,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { Engine } from "../api";
import type { Names } from "./api";

/** An SQL or JSON editor: completion from the schema, search, undo that
 *  survives being closed, and marks for the statement at the cursor and for
 *  the place an error is at. */
const props = withDefaults(
  defineProps<{
    modelValue: string;
    engine?: Engine;
    language?: "sql" | "json";
    names?: Names[];
    /** Remembers the undo history under this name. */
    keep?: string;
    readonly?: boolean;
    placeholder?: string;
    label: string;
    /** The statement at the cursor. */
    active?: { from: number; to: number } | null;
    /** Where an error is. */
    problem?: number | null;
  }>(),
  { engine: "mysql", language: "sql", names: () => [], keep: "", readonly: false, placeholder: "", active: null, problem: null },
);
const emit = defineEmits<{
  "update:modelValue": [string];
  /** The cursor moved. */
  move: [position: number];
  run: [all: boolean];
  save: [];
}>();

const host = ref<HTMLElement | null>(null);
let view: EditorView | null = null;

const DIALECTS = { mysql: MySQL, mariadb: MariaSQL, postgres: PostgreSQL, sqlite: SQLite, redis: SQLite };

const color = (name: string): string => `hsl(var(--${name}))`;
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: color("brand"), fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: color("info") },
  { tag: [t.number, t.bool, t.null, t.atom], color: color("warning") },
  { tag: [t.typeName, t.standard(t.name)], color: color("info") },
  { tag: t.propertyName, color: color("brand") },
  { tag: [t.comment, t.lineComment, t.blockComment], color: color("faint"), fontStyle: "italic" },
  { tag: [t.operator, t.punctuation], color: color("muted-foreground") },
]);
const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: color("foreground"), fontSize: "12.5px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace', lineHeight: "1.6" },
  ".cm-content": { padding: "8px 0", caretColor: color("foreground") },
  ".cm-line": { padding: "0 12px 0 10px" },
  ".cm-gutters": { backgroundColor: "transparent", color: color("faint"), border: "none", paddingLeft: "6px" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLineGutter": { color: color("foreground") },
  ".cm-cursor": { borderLeftColor: color("foreground"), borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "hsl(var(--live) / 0.3) !important",
  },
  ".cm-selectionMatch": { backgroundColor: "hsl(var(--live) / 0.18)" },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": { backgroundColor: color("selected"), outline: "none" },
  ".cm-statement": { boxShadow: `inset 2px 0 0 ${color("live")}` },
  ".cm-problem": { textDecoration: `underline wavy ${color("destructive")}`, textUnderlineOffset: "3px" },
  ".cm-placeholder": { color: color("faint") },
  ".cm-tooltip": { border: `1px solid ${color("border")}`, backgroundColor: color("popover"), color: color("popover-foreground") },
  ".cm-tooltip-autocomplete > ul": { fontFamily: '"JetBrains Mono", monospace', fontSize: "12px", maxHeight: "16em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "3px 8px !important" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: color("accent"), color: color("accent-foreground") },
  ".cm-completionMatchedText": { textDecoration: "none", color: color("brand"), fontWeight: "700" },
  ".cm-completionDetail": { color: color("faint"), fontStyle: "normal", marginLeft: "1.5em" },
  ".cm-panels": { backgroundColor: color("background"), color: color("foreground"), borderColor: color("border") },
  ".cm-panel.cm-search": { padding: "6px 10px", fontFamily: "inherit", fontSize: "12px" },
  ".cm-panel.cm-search label": { fontSize: "12px" },
  ".cm-textfield": { border: `1px solid ${color("input")}`, backgroundColor: color("card"), fontSize: "12px", padding: "3px 6px" },
  ".cm-button": {
    backgroundImage: "none",
    border: `1px solid ${color("input")}`,
    backgroundColor: color("card"),
    color: color("foreground"),
    fontSize: "12px",
    padding: "3px 8px",
  },
  ".cm-searchMatch": { backgroundColor: "hsl(var(--warning) / 0.25)" },
  ".cm-searchMatch-selected": { backgroundColor: "hsl(var(--live) / 0.5)" },
});

const setMarks = StateEffect.define<{ active: { from: number; to: number } | null; problem: number | null }>();
const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setMarks)) continue;
      const { active, problem } = effect.value;
      const doc = transaction.state.doc;
      const all = [];
      if (active) {
        const last = doc.lineAt(Math.min(active.to, doc.length)).number;
        for (let n = doc.lineAt(Math.min(active.from, doc.length)).number; n <= last; n += 1) {
          all.push(Decoration.line({ class: "cm-statement" }).range(doc.line(n).from));
        }
      }
      if (problem !== null && doc.length) {
        const from = Math.min(Math.max(problem, 0), doc.length - 1);
        const word = transaction.state.wordAt(from);
        all.push(Decoration.mark({ class: "cm-problem" }).range(word?.from ?? from, word?.to ?? from + 1));
      }
      next = Decoration.set(all, true);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const language = new Compartment();
const writing = new Compartment();

function languageOf(): Extension {
  if (props.language === "json") return json();
  const schema: Record<string, SQLNamespace> = {};
  const flat = props.engine !== "postgres";
  for (const { schema: name, table, columns } of props.names) {
    if (flat || !name) schema[table] = columns;
    else (schema[name] ??= {} as Record<string, string[]>)[table as never] = columns as never;
  }
  return sql({
    dialect: DIALECTS[props.engine],
    schema,
    upperCaseKeywords: true,
    ...(flat ? {} : { defaultSchema: "public" }),
  });
}

const mayWrite = (): Extension => [EditorState.readOnly.of(props.readonly), EditorView.editable.of(!props.readonly)];

function extensions(): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ icons: false, activateOnTyping: true }),
    highlightSelectionMatches(),
    search({ top: true }),
    syntaxHighlighting(highlight),
    theme,
    marks,
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": props.label, spellcheck: "false", autocorrect: "off", autocapitalize: "off" }),
    placeholderText(props.placeholder),
    language.of(languageOf()),
    writing.of(mayWrite()),
    Prec.highest(
      keymap.of([
        { key: "Mod-Enter", run: () => (emit("run", false), true) },
        { key: "Shift-Mod-Enter", run: () => (emit("run", true), true) },
        { key: "Mod-s", run: () => (emit("save"), true) },
      ]),
    ),
    keymap.of([...closeBracketsKeymap, ...completionKeymap, ...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) emit("update:modelValue", update.state.doc.toString());
      if (update.docChanged || update.selectionSet) emit("move", update.state.selection.main.head);
    }),
  ];
}

function initial(): EditorState {
  const config = { doc: props.modelValue, extensions: extensions() };
  const before = props.keep ? kept.get(props.keep) : undefined;
  if (before && (before as { doc?: string }).doc === props.modelValue) {
    try {
      return EditorState.fromJSON(before, config, { history: historyField });
    } catch {
      kept.delete(props.keep);
    }
  }
  return EditorState.create(config);
}

function mark(): void {
  view?.dispatch({ effects: setMarks.of({ active: props.active, problem: props.problem }) });
}

onMounted(() => {
  view = new EditorView({ state: initial(), parent: host.value! });
  mark();
  emit("move", view.state.selection.main.head);
});
onBeforeUnmount(() => {
  if (view && props.keep) kept.set(props.keep, view.state.toJSON({ history: historyField }));
  view?.destroy();
  view = null;
});

watch(
  () => props.modelValue,
  (text) => {
    if (view && text !== view.state.doc.toString()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    }
  },
);
watch(
  () => [props.engine, props.names, props.language],
  () => view?.dispatch({ effects: language.reconfigure(languageOf()) }),
);
watch(
  () => props.readonly,
  () => view?.dispatch({ effects: writing.reconfigure(mayWrite()) }),
);
watch(() => [props.active?.from, props.active?.to, props.problem], mark);

defineExpose({
  focus: () => view?.focus(),
  selection: () => {
    const { from, to } = view!.state.selection.main;
    return { from, to, text: view!.state.sliceDoc(from, to) };
  },
  /** Puts text at the cursor, in place of the selection. */
  insert: (text: string) => {
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  },
  goTo: (position: number) => {
    if (!view) return;
    const at = Math.min(Math.max(position, 0), view.state.doc.length);
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
    view.focus();
  },
});
</script>

<template>
  <div ref="host" class="selectable h-full min-h-0 overflow-hidden" />
</template>
