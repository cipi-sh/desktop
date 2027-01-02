<script lang="ts">
/** What an editor held when it was last on screen, to undo further back. */
const kept = new Map<string, unknown>();
</script>

<script setup lang="ts">
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { MariaSQL, MySQL, PostgreSQL, sql, SQLite, type SQLNamespace } from "@codemirror/lang-sql";
import { bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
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
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { codeHighlight as highlight, codeTheme as theme } from "@/lib/codeTheme";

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
