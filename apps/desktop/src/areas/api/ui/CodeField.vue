<script setup lang="ts">
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, codeFolding, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers, placeholder as placeholderText } from "@codemirror/view";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { support, type LanguageName } from "@/areas/site/code/languages";
import { codeHighlight, codeTheme } from "@/lib/codeTheme";

/** A text with its colours, to write or only to read. In JSON it tells the
 *  path of the value at the cursor. */
const props = withDefaults(defineProps<{ modelValue: string; language: LanguageName; label: string; readonly?: boolean; placeholder?: string; wrap?: boolean }>(), { readonly: false, placeholder: "", wrap: true });
const emit = defineEmits<{ "update:modelValue": [string]; send: []; path: [string | null] }>();

const host = ref<HTMLElement | null>(null);
let view: EditorView | null = null;
const language = new Compartment();

async function speak(): Promise<void> {
  const wanted = props.language;
  const found = await support(wanted, "").catch(() => []);
  if (!view || props.language !== wanted) return;
  // `{{variables}}` are not JSON: what is written is not marked as wrong for them.
  view.dispatch({ effects: language.reconfigure(wanted === "JSON" && Array.isArray(found) ? found.slice(0, 1) : found) });
}

/** `data.0.id` for the value at a place. */
function pathAt(state: EditorState, place: number): string | null {
  if (props.language !== "JSON") return null;
  const steps: string[] = [];
  let node = syntaxTree(state).resolveInner(place, 1);
  while (node.parent) {
    const { parent } = node;
    if (node.name === "Property") {
      const name = node.getChild("PropertyName");
      if (name) {
        const text = state.sliceDoc(name.from + 1, name.to - 1);
        steps.unshift(/^[^.[\]]+$/.test(text) ? text : `["${text}"]`);
      }
    } else if (parent.name === "Array" && node.name !== "[" && node.name !== "]") {
      let at = 0;
      for (let before = node.prevSibling; before; before = before.prevSibling) if (!["[", ",", "]"].includes(before.name)) at++;
      steps.unshift(String(at));
    }
    node = parent;
  }
  return steps.join(".").replace(/\.\[/g, "[") || null;
}

onMounted(() => {
  if (!host.value) return;
  view = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        lineNumbers(), foldGutter({ openText: "⌄", closedText: "›" }), codeFolding(), history(), drawSelection(), indentOnInput(), bracketMatching(), highlightSelectionMatches(), search({ top: true }),
        syntaxHighlighting(codeHighlight), codeTheme, language.of([]),
        ...(props.wrap ? [EditorView.lineWrapping] : []),
        ...(props.readonly ? [EditorState.readOnly.of(true)] : [closeBrackets(), placeholderText(props.placeholder)]),
        Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (emit("send"), true) }])),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...(props.readonly ? [] : [indentWithTab])]),
        EditorView.contentAttributes.of({ "aria-label": props.label, spellcheck: "false" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !props.readonly) emit("update:modelValue", update.state.doc.toString());
          if (update.selectionSet) emit("path", pathAt(update.state, update.state.selection.main.head));
        }),
      ],
    }),
  });
  void speak();
});
onBeforeUnmount(() => {
  view?.destroy();
  view = null;
});
watch(
  () => props.modelValue,
  (text) => {
    if (view && view.state.doc.toString() !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  },
);
watch(() => props.language, speak);
</script>

<template>
  <div ref="host" class="h-full min-h-0 overflow-hidden bg-card" data-testid="code-field" />
</template>
