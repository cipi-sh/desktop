<script setup lang="ts">
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { Bold, Code, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListChecks, ListOrdered, MessageSquareQuote, PenTool, SquareCode, Table2 } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { freeName, isPicture, slug } from "@/areas/brief/lib/files";
import { useDrop } from "@/areas/images/useDrop";
import { putBytes } from "@/areas/site/api";
import { codeHighlight, codeTheme } from "@/lib/codeTheme";
import { toastOnError } from "@/lib/toastActions";

import { FILES, FOLDER, takeFiles } from "../api";
import { relative } from "../lib/links";
import { usePictures } from "../usePictures";
import { languageIn } from "./fences";
import { around, block, mention, slash, starting } from "./insert";
import { type Drawn, live } from "./live";

/** The text of a page, which looks like the page while it is written. */
const props = defineProps<{ modelValue: string; site: string; page: string; pages: readonly { path: string; title: string }[]; files: readonly string[]; paths: readonly string[]; autofocus?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [string]; draw: [Drawn]; added: [] }>();

const host = ref<HTMLElement | null>(null);
const picker = ref<HTMLInputElement | null>(null);
let view: EditorView | null = null;
const pictures = usePictures(() => props.site);

/** The languages of the blocks, loaded when one is met. */
const known = new Map<string, LanguageDescription>();
function language(info: string): LanguageDescription | null {
  const name = info.trim().split(/[\s,{:]/)[0]!.toLowerCase();
  if (!name || name === "mermaid") return null;
  if (!known.has(name)) known.set(name, LanguageDescription.of({ name, load: async () => (await languageIn(name)) ?? (await languageIn("text"))! }));
  return known.get(name)!;
}
const draw = (from: number, to: number): void => {
  if (view) emit("draw", { from, to, code: view.state.sliceDoc(from, to) });
};
/** A widget knows where its block starts, not its text. */
function drawBlock(at: number): void {
  if (!view) return;
  const { doc } = view.state;
  const first = doc.lineAt(at);
  let last = first.number + 1;
  while (last < doc.lines && !/^\s*(```|~~~)/.test(doc.line(last).text)) last++;
  draw(first.to + 1, Math.max(first.to + 1, doc.line(last).from - 1));
}
function newDrawing(): void {
  const at = view?.state.selection.main.head ?? 0;
  emit("draw", { from: at, to: at, code: null });
}
const offer = { get page() { return props.page; }, pages: () => props.pages, paths: () => props.paths, picture: () => picker.value?.click(), drawing: newDrawing };

// ── pictures and files ──
function show(paths: string[]): void {
  if (!view) return;
  block(view, `${paths.map((p) => `${isPicture(p) ? "!" : ""}[${p.slice(p.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")}](${encodeURI(relative(props.page, p))})`).join("\n\n")}\n`);
  emit("added");
}
async function add(files: Iterable<File>): Promise<void> {
  const went: string[] = [];
  await toastOnError("Couldn't add it", async () => {
    for (const file of files) {
      const dot = file.name.lastIndexOf(".");
      const [stem, ending] = dot > 0 ? [file.name.slice(0, dot), file.name.slice(dot).toLowerCase()] : [file.name, file.type === "image/png" ? ".png" : ""];
      const name = freeName(slug(/^image$/i.test(stem) ? props.page.replace(/\.md$/, "") : stem) || "file", [...props.files, ...went].map((p) => p.slice(FILES.length + 1)), ending);
      went.push((await putBytes(props.site, `${FOLDER}/${FILES}/${name}`, new Uint8Array(await file.arrayBuffer()))).slice(FOLDER.length + 1));
    }
  });
  if (went.length) show(went);
}
function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  void add([...(input.files ?? [])]).then(() => (input.value = ""));
}
const { over } = useDrop((paths) => void toastOnError("Couldn't add it", async () => show(await takeFiles(props.site, paths))));

function create(): EditorState {
  return EditorState.create({
    doc: props.modelValue,
    extensions: [
      history(), drawSelection(), closeBrackets(), search({ top: true }),
      EditorView.lineWrapping, EditorState.allowMultipleSelections.of(true),
      markdown({ base: markdownLanguage, codeLanguages: language, addKeymap: false }),
      syntaxHighlighting(codeHighlight), codeTheme,
      live({ picture: (href) => pictures.of(props.page, href), drawn: pictures.drawn, draw: drawBlock }),
      autocompletion({ override: [slash(offer), mention(offer)], icons: false, defaultKeymap: false }),
      placeholder("Write. / for what can go here, @ for a page or a file"),
      keymap.of([
        ...completionKeymap,
        { key: "Mod-b", run: around("**") }, { key: "Mod-i", run: around("_") }, { key: "Mod-e", run: around("`") },
        ...markdownKeymap, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab,
      ]),
      EditorView.contentAttributes.of({ "aria-label": "Text of the page", spellcheck: "true" }),
      EditorView.domEventHandlers({
        paste: (event) => {
          const files = [...(event.clipboardData?.files ?? [])];
          if (!files.length || event.clipboardData?.getData("text/plain")) return false;
          event.preventDefault();
          void add(files);
          return true;
        },
      }),
      EditorView.updateListener.of((u) => u.docChanged && emit("update:modelValue", u.state.doc.toString())),
    ],
  });
}
onMounted(() => {
  if (!host.value) return;
  view = new EditorView({ parent: host.value, state: create() });
  if (!props.autofocus) return;
  view.dispatch({ selection: { anchor: view.state.doc.length } });
  view.focus();
});
onBeforeUnmount(() => view?.destroy());
watch(() => props.modelValue, (now) => {
  if (!view) return;
  const was = view.state.doc.toString();
  if (was === now) return;
  // Written by somebody else: only what differs changes, and the cursor stays.
  let [from, end] = [0, 0];
  const most = Math.min(was.length, now.length);
  while (from < most && was[from] === now[from]) from++;
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  view.dispatch({ changes: { from, to: was.length - end, insert: now.slice(from, now.length - end) } });
});
const run = (command: (v: EditorView) => boolean): void => {
  if (!view) return;
  command(view);
  view.focus();
};
const TOOLS = [
  [{ name: "Heading", icon: Heading2, run: starting("## ") }, { name: "Smaller heading", icon: Heading3, run: starting("### ") }],
  [{ name: "Bold", icon: Bold, run: around("**") }, { name: "Italic", icon: Italic, run: around("_") }, { name: "Code in the text", icon: Code, run: around("`") }],
  [{ name: "List", icon: List, run: starting("- ") }, { name: "Numbered list", icon: ListOrdered, run: starting("1. ") }, { name: "Checklist", icon: ListChecks, run: starting("- [ ] ") }],
  [{ name: "Table", icon: Table2, run: (v: EditorView) => (block(v, "| | |\n| --- | --- |\n| | |\n"), true) }, { name: "Block of code", icon: SquareCode, run: (v: EditorView) => (block(v, "```php\n|\n```"), true) }, { name: "Note", icon: MessageSquareQuote, run: (v: EditorView) => (block(v, "> [!NOTE]\n> "), true) }],
  [{ name: "Link to a page or a file", icon: Link2, run: (v: EditorView) => {
    const at = v.state.selection.main.head;
    const space = at > 0 && !/\s/.test(v.state.sliceDoc(at - 1, at)) ? " @" : "@";
    v.dispatch({ changes: { from: at, insert: space }, selection: { anchor: at + space.length }, userEvent: "input.type" });
    return true;
  } }, { name: "Picture or file", icon: ImagePlus, run: () => (picker.value?.click(), true) }, { name: "Drawing", icon: PenTool, run: () => (newDrawing(), true) }],
];
defineExpose({
  focus: () => view?.focus(),
  /** Puts a drawing where it was asked for. */
  drawn(at: Drawn, code: string): void {
    if (!view) return;
    if (at.code === null) block(view, `\`\`\`mermaid\n${code}\n\`\`\`\n`);
    else view.dispatch({ changes: { from: at.from, to: at.to, insert: code } });
  },
});
</script>

<template>
  <div class="relative" data-testid="doc-editor">
    <div class="sticky top-0 z-10 -mx-2 mb-4 flex flex-wrap items-center gap-x-2 border-b bg-card/95 px-1 py-1" role="toolbar" aria-label="Format">
      <div v-for="(group, i) in TOOLS" :key="i" class="flex items-center pr-2" :class="i < TOOLS.length - 1 && 'border-r'">
        <button v-for="t in group" :key="t.name" type="button" class="grid size-8 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground" :aria-label="t.name" :title="t.name" @mousedown.prevent @click="run(t.run)"><component :is="t.icon" class="size-4" /></button>
      </div>
      <span class="flex-1" /><slot name="tools" />
    </div>
    <input ref="picker" type="file" multiple class="hidden" @change="onPick" />
    <div ref="host" />
    <div v-if="over" class="pointer-events-none fixed inset-4 z-30 grid place-items-center border-2 border-dashed border-brand bg-background/90 text-[17px] font-semibold">Drop to add to the page</div>
  </div>
</template>
