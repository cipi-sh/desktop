<script setup lang="ts">
import { Files, GitCompare, Keyboard, ListTree, PanelRightOpen, Search, Sparkles, SlidersHorizontal, SquareTerminal, TriangleAlert, WandSparkles, WrapText, X } from "lucide-vue-next";
import { openSearchPanel } from "@codemirror/search";
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuRoot, ContextMenuSeparator, ContextMenuTrigger } from "reka-ui";
import { computed, inject, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";

import ChangeLetter from "@/areas/git/components/ChangeLetter.vue";
import { gitDiff, type FileDiff } from "@/areas/git/api";
import DiffLines from "@/areas/git/components/DiffLines.vue";
import Button from "@/components/ui/Button.vue";
import Modal from "@/components/ui/Modal.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useNarrow } from "@/composables/useNarrow";
import { useSiteEditor } from "@/composables/useSiteEditor";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { isMac } from "@/lib/shortcuts/platform";
import { OPEN_PALETTE_KEY } from "@/lib/shortcuts/registry";
import { cn } from "@/lib/utils";

import { checkPhp, formatFile, keptFile } from "../api";
import ChatPanel from "../assistant/ChatPanel.vue";
import { useChats } from "../assistant/useChats";
import { useChatNews } from "../assistant/useChatNews";
import { placeOf } from "../assistant/words";
import Splitter from "../components/Splitter.vue";
import ActionMenu from "./ActionMenu.vue";
import type { Assistant } from "./assist";
import ChangeDialog from "./ChangeDialog.vue";
import CodeBar from "./CodeBar.vue";
import CodeEditor from "./CodeEditor.vue";
import CodePane from "./CodePane.vue";
import { shown, type CodeActions, type QuickMode, type SideTab } from "./commands";
import DiffView from "./DiffView.vue";
import EditorTabs from "./EditorTabs.vue";
import { openOutside, type Action, type Selected } from "./engineApi";
import FileIcon from "./FileIcon.vue";
import FileTree from "./FileTree.vue";
import ImagePreview from "./ImagePreview.vue";
import { groupOf, howFor, isFormattedOnSave, setOnSave } from "./formatting";
import FormatSettings from "./FormatSettings.vue";
import KeysDialog from "./KeysDialog.vue";
import { hasDots, isRead, languageOf } from "./languages";
import { baseName, folderOf } from "./paths";
import QuickOpen from "./QuickOpen.vue";
import SearchPane from "./SearchPane.vue";
import { chatShown as chatKept, chatWidth, dockHeight, sideShown, treeWidth, wrapLines } from "./settings";
import TerminalDock from "./TerminalDock.vue";
import { isDirty, useCode } from "./useCode";
import { useCommands } from "./useCommands";
import { useEngine, type At } from "./useEngine";
import { useGitLetters } from "./useGitLetters";
import { useOutline } from "./useOutline";
import { useShells } from "./useShells";

/** The code of a site: its files, terminals, and an assistant. */
const props = defineProps<{ site: SiteEntry; url: string; goTo: { path: string; line?: number } | null; ask: string | null; terminal: boolean }>();
const emit = defineEmits<{ arrived: [] }>();

const router = useRouter();
const toast = useToast();
const name = props.site.name;
const root = computed(() => props.site.document_root);
const store = useCode(name);
const shells = useShells(name);
const chats = useChats(name);
const { repository, branch, letters, refresh } = useGitLetters(() => name, () => root.value);

watch(
  () => [props.site, props.url] as const,
  ([site, url]) => chats.settle(placeOf(site, url)),
  { immediate: true },
);

const mac = isMac();
const side = ref<SideTab>("files");
const searched = ref({ text: "", replacing: false, turn: 0 });
const quick = ref<{ open: boolean; mode: QuickMode }>({ open: false, mode: "" });
const dock = ref(shells.shells.list.length > 0 && shells.shells.active !== null);
const chat = ref<InstanceType<typeof ChatPanel> | null>(null);
const tabs = ref<InstanceType<typeof EditorTabs> | null>(null);
const tree = ref<InstanceType<typeof FileTree> | null>(null);
const editor = ref<InstanceType<typeof CodeEditor> | null>(null);
const at = ref({ path: "", line: 1, column: 1, selected: "" });
const mistakes = ref(new Map<string, { line: number; message: string }>());

const file = computed(() => store.find(store.code.active));
const mistake = computed(() => (file.value ? (mistakes.value.get(file.value.path) ?? null) : null));
const changed = computed(() => [...letters.value].sort(([a], [b]) => a.localeCompare(b)));

// ── what is known of the code ──
const textPath = computed(() => (file.value?.state === "text" ? file.value.path : null));
const cursor = (): At | null => (textPath.value && at.value.path === textPath.value ? { path: at.value.path, line: at.value.line, column: at.value.column } : null);
const engine = useEngine(name, store, cursor);
const outline = useOutline(engine, () => file.value, cursor);
const reads = (): boolean => textPath.value !== null && isRead(textPath.value);
const here = (place: { line: number; column: number }): At => ({ path: textPath.value ?? "", ...place });
const assistant: Assistant = {
  mac,
  reads,
  dots: () => textPath.value !== null && hasDots(textPath.value),
  complete: (place, text, asked) => engine.complete(here(place), text, asked),
  about: (place, text) => engine.about(here(place), text),
  follow: (place) => void engine.definition(here(place)),
};
watch(engine.answer, (answer) => answer && ((side.value = "code"), (sideShown.value = true)));
/** Asks about what the cursor is on. */
function ask(what: (at: At) => unknown): void {
  const now = cursor();
  if (now) void what(now);
}

const menu = shallowRef<{ actions: Action[]; selected: Selected; at: { left: number; top: number; bottom: number } } | null>(null);
async function listActions(): Promise<{ actions: Action[]; selected: Selected } | null> {
  const selected = editor.value?.selected();
  if (!textPath.value || !selected) return null;
  const actions = await engine.actions(textPath.value, selected).catch((e: IpcError) => (toast.error("Couldn't read the code", e.message), null));
  return actions && { actions, selected };
}
async function showActions(): Promise<void> {
  const spot = editor.value?.spot();
  const found = await listActions();
  if (found && spot) menu.value = { ...found, at: spot };
}
const MISSING: Record<string, string> = {
  rename: "There is nothing here that can have another name.",
  extract_variable: "Select what to take out first.",
  extract_method: "Select the lines to take out first.",
  inline: "Put the cursor on a variable that gets its value once.",
  move: "Put the cursor on the name of a class.",
  implement: "The class here has every method it must have.",
  tidy: "There are no imports to put in order.",
};
async function change(id: string): Promise<void> {
  const found = await listActions();
  const action = found?.actions.find((a) => a.id === id);
  if (action && found && textPath.value) await engine.begin(action, textPath.value, found.selected);
  else if (found) toast.info(MISSING[id] ?? "That can't be done here.");
}
function chosen(action: Action): void {
  const from = menu.value;
  menu.value = null;
  if (from && textPath.value) void engine.begin(action, textPath.value, from.selected);
  editor.value?.focus();
}

// ── a comparison takes the place of the editor ──
const compared = shallowRef<{ path: string; title: string; before: string; after: string } | { path: string; title: string; diff: FileDiff } | null>(null);
watch(() => store.code.active, () => (compared.value = null));
watch(() => file.value?.goTo, (to) => to && (compared.value = null));
async function compareKept(moment: string, path: string): Promise<void> {
  try {
    const { before, after } = await keptFile(name, moment, path);
    compared.value = { path, title: "Since before that message", before: before ?? "", after: after ?? "" };
  } catch (e) {
    toast.error("Couldn't compare it", (e as IpcError).message);
  }
}
async function compareGit(path: string): Promise<void> {
  const repo = repository.value;
  if (!repo) return;
  const inside = root.value.startsWith(`${repo.root}/`) ? `${root.value.slice(repo.root.length + 1)}/` : "";
  try {
    const options = { paths: [`${inside}${path}`] };
    const [diff] = [...(await gitDiff(repo.id, { of: "unstaged" }, options)), ...(await gitDiff(repo.id, { of: "staged" }, options))];
    if (diff) compared.value = { path, title: "Since the last commit", diff };
    else await store.open(path);
  } catch (e) {
    toast.error("Couldn't compare it", (e as IpcError).message);
  }
}

// ── saving ──
const saving = ref(false);
/** A tool that takes longer than this is not waited for. */
const PATIENCE = 1500;
const later = (ms: number): Promise<"late"> => new Promise((done) => setTimeout(() => done("late"), ms));

async function save(anyway = false): Promise<void> {
  const now = file.value;
  if (!now || now.state !== "text" || saving.value) return;
  saving.value = true;
  await keepFile(now.path, anyway);
  saving.value = false;
  void refresh();
}
/** Lays a file out, if it is to be, and saves it. */
async function keepFile(path: string, anyway = false): Promise<void> {
  try {
    if (isFormattedOnSave(path, name)) {
      const laid = layOut(path, true);
      // What is written is safe first. Saved again once it is laid out.
      if ((await Promise.race([laid, later(PATIENCE)])) === "late") void laid.then((done) => (done ? store.save(path).catch(() => {}) : undefined));
    }
    await store.save(path, anyway);
    await check(path);
  } catch (e) {
    const { code, message } = e as IpcError;
    if (code !== "changed") toast.error(`Couldn't save ${baseName(path)}`, message);
  }
}
function mark(path: string, found: { line: number; message: string } | null): void {
  const next = new Map(mistakes.value);
  if (found) next.set(path, found);
  else next.delete(path);
  mistakes.value = next;
}
async function check(path: string): Promise<void> {
  if (languageOf(path) === "PHP") mark(path, await checkPhp(name, path).catch(() => null));
}
/** Whether it changed something. `quiet` is for when nobody asked for it. */
async function layOut(path: string, quiet = false): Promise<boolean> {
  const before = store.find(path)?.text;
  if (before === undefined) return false;
  try {
    const { text, mistake: found } = await formatFile(name, path, before, howFor(path));
    mark(path, found);
    // More was written while it was at it: that text is not this one.
    if (text === null || text === before || store.find(path)?.text !== before) return false;
    store.put(path, text);
    return true;
  } catch (e) {
    const { message } = e as IpcError;
    if (!quiet) toast.error(`Couldn't lay out ${baseName(path)}`, message);
    return false;
  }
}
const formatShown = ref(false);
const onSave = computed({
  get: () => !!textPath.value && isFormattedOnSave(textPath.value, name),
  set: (on) => textPath.value && setOnSave(textPath.value, name, on),
});
async function saveAll(): Promise<void> {
  for (const open of store.code.tabs.filter(isDirty)) await keepFile(open.path);
  void refresh();
}

// ── another editor ──
const { editorChoice } = useSiteEditor(() => props.site);
async function outside(app?: string): Promise<void> {
  const now = file.value;
  const { value: choice } = editorChoice;
  const which = app ?? (choice.kind === "ide" ? choice.id : textPath.value ? "text" : "folder");
  const plain = which === "text" && !textPath.value ? "folder" : which;
  if (now && isDirty(now) && plain !== "terminal" && plain !== "folder") {
    // The other editor reads the disk.
    await save();
    if (isDirty(now)) return;
  }
  const place = now && plain !== "terminal" ? { path: now.path, line: at.value.line, column: at.value.column } : null;
  await openOutside(name, place, plain).catch((e: IpcError) => toast.error("Couldn't open it", e.message));
}
async function copyPath(whole: boolean): Promise<void> {
  const path = store.code.active;
  if (!path) return;
  const text = whole ? `${root.value}/${path}` : path;
  await navigator.clipboard.writeText(text).then(() => toast.success("Copied", text), () => toast.error("The clipboard is not available."));
}

// ── terminals ──
async function terminal(folder = ""): Promise<void> {
  await shells.open({ folder });
  dock.value = true;
}
async function toggleDock(): Promise<void> {
  const shown = !dock.value;
  if (shown && !shells.shells.list.length) await shells.open();
  dock.value = shown;
}
watch(() => shells.shells.list.length, (now, before) => now > before && (dock.value = true));

// ── the assistant: beside the code, or over it where there is no room for both ──
const page = ref<HTMLElement | null>(null);
const narrow = useNarrow(page, 960);
const over = ref(false);
const chatShown = computed({
  get: () => (narrow.value ? over.value : chatKept.value),
  set: (shown) => {
    if (narrow.value) over.value = shown;
    else chatKept.value = shown;
  },
});
async function tell(text: string, whole = false): Promise<void> {
  chatShown.value = true;
  await nextTick();
  await nextTick();
  if (whole) chat.value?.write(text);
  else chat.value?.mention(text);
}
function giveSelection(): void {
  const path = store.code.active;
  if (!path) return;
  const lines = at.value.selected.split("\n").length;
  void tell(at.value.selected ? `${path}:${at.value.line - lines + 1 || 1}-${at.value.line}` : path);
}
useChatNews(chats, (id) => chatShown.value && chats.chats.active === id, () => {
  // What it changed is on the disk already.
  void store.look();
  void refresh();
});

const review = (): void => void (repository.value && router.push(`/git/${repository.value.id}`));
const editPicture = (path: string): void => void router.push({ path: "/images", query: { site: name, path } });

// ── what the address asks for ──
watch(
  () => [props.goTo, props.ask, props.terminal] as const,
  async ([to, ask, shell]) => {
    if (to) await store.open(to.path, { line: to.line });
    if (ask) await tell(ask, true);
    if (shell && !dock.value) await toggleDock();
    if (to || ask || shell) emit("arrived");
  },
  { immediate: true },
);

function showSide(tab: SideTab, replacing = false): void {
  if (tab === "search") {
    const text = at.value.selected.includes("\n") ? "" : at.value.selected;
    if (side.value !== "search" || text || replacing !== searched.value.replacing) searched.value = { text, replacing, turn: searched.value.turn + 1 };
  }
  side.value = tab;
  sideShown.value = true;
}

// ── the commands ──
const palette = inject(OPEN_PALETTE_KEY, () => {});
const keysShown = ref(false);
const actions: CodeActions = {
  view: () => editor.value?.view() ?? null,
  quick: (mode) => (quick.value = { open: true, mode }),
  definition: () => ask(engine.definition),
  usages: () => ask(engine.usages),
  implementations: () => ask(engine.implementations),
  hierarchy: () => ask(engine.hierarchy),
  outline: () => ((engine.answer.value = null), showSide("code")),
  hover: () => editor.value?.hover(),
  parameters: () => editor.value?.parameters(),
  back: () => void engine.back(),
  forward: () => void engine.forward(),
  change: (id) => void change(id),
  changes: () => void showActions(),
  takeBack: () => void engine.takeBack(),
  save: () => void save(),
  saveAll: () => void saveAll(),
  format: () => textPath.value && void layOut(textPath.value),
  formatting: () => (formatShown.value = true),
  closeTab: () => tabs.value?.closeActive(),
  closeOthers: () => tabs.value?.closeOthers(),
  closeAll: () => tabs.value?.closeAll(),
  reopenTab: () => void store.reopen(),
  keepTab: () => file.value && (file.value.passing = false),
  stepTab: (by) => store.step(by),
  side: showSide,
  toggleSide: () => (sideShown.value = !sideShown.value),
  toggleDock: () => void toggleDock(),
  newTerminal: () => void terminal(),
  toggleWrap: () => (wrapLines.value = !wrapLines.value),
  copyPath: (whole) => void copyPath(whole),
  outside: (app) => void outside(app),
  assistant: giveSelection,
  keys: () => (keysShown.value = true),
  cipi: () => palette(),
};
const { can, run, runId, waiting } = useCommands({
  on: actions,
  path: () => textPath.value,
  reads,
  tabs: () => store.code.tabs.length,
  also: {
    refresh: () => void store.look(),
    create: () => (showSide("files"), void tree.value?.create()),
    find: () => {
      const view = editor.value?.view();
      if (view) openSearchPanel(view);
    },
  },
});
const key = (id: string): string => shown(id, mac);

// ── the menu of the text ──
const inText = computed(() => reads());
async function clip(what: "cut" | "copy" | "paste"): Promise<void> {
  const view = editor.value?.view();
  if (!view) return;
  view.focus();
  if (what !== "paste") return void document.execCommand(what);
  const text = await navigator.clipboard.readText().catch(() => null);
  if (text === null) toast.info(`Paste with ${mac ? "⌘V" : "Ctrl+V"}.`, "The clipboard can't be read from a menu here.");
  else view.dispatch(view.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
}

let stop: () => void = () => {};
onMounted(() => {
  stop = store.follow();
  void engine.start();
});
onUnmounted(() => stop());

const ITEM = "flex cursor-pointer select-none items-center gap-6 px-2.5 py-1.5 text-[13px] outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:opacity-45";
/** What the menu of the text has, in the words of a menu. */
const MENU = [["definition", "Go to where it is defined"], ["usages", "Find where it is used"], ["implementations", "Go to what implements it"], ["hierarchy", "What it inherits from"], ["rename", "Rename it everywhere…"], ["changes", "What can be done here…"]] as const;
/** Where to begin, when nothing is open. */
const START = [["file", "Go to a file"], ["symbol", "Go to a class or a method"], ["findInFiles", "Search in every file"], ["commands", "All the commands"], ["dock", "Terminal"], ["assistant", "Ask the assistant"], ["outside", "Show the folder of the site"]] as const;
const SIDE = "grid h-9 flex-1 place-items-center border-b-2 border-transparent text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground";
const STATUS = "flex h-full items-center gap-1.5 px-2 hover:bg-accent hover:text-foreground";
</script>

<template>
  <div ref="page" class="flex h-full min-h-0 flex-col" data-testid="code-view">
    <div class="relative flex min-h-0 flex-1">
      <aside v-show="sideShown" class="flex min-h-0 shrink-0 flex-col bg-background" :style="{ width: `${treeWidth}px` }">
        <div role="tablist" aria-label="Side panel" class="flex h-9 shrink-0 border-b">
          <button type="button" role="tab" :class="SIDE" :aria-selected="side === 'files'" aria-label="Files" :title="`Files ${key('files')}`" @click="side = 'files'"><Files class="size-4" /></button>
          <button type="button" role="tab" :class="SIDE" :aria-selected="side === 'search'" aria-label="Search" :title="`Search ${key('findInFiles')}`" data-testid="side-search" @click="side = 'search'"><Search class="size-4" /></button>
          <button v-if="repository" type="button" role="tab" :class="[SIDE, 'relative']" :aria-selected="side === 'changes'" aria-label="Changes" title="What changed since the last commit" data-testid="side-changes" @click="side = 'changes'">
            <GitCompare class="size-4" /><span v-if="letters.size" class="absolute right-2 top-1 bg-live px-1 text-[10px] font-semibold leading-4 text-black">{{ letters.size > 99 ? "99+" : letters.size }}</span>
          </button>
          <button type="button" role="tab" :class="SIDE" :aria-selected="side === 'code'" aria-label="What is in the code" title="What is in this file, who uses it, what it comes from" data-testid="side-code" @click="side = 'code'"><ListTree class="size-4" /></button>
        </div>
        <FileTree ref="tree" v-show="side === 'files'" class="min-h-0 flex-1" :store="store" :root="root" :letters="letters" assistant @terminal="terminal" @mention="tell" @picture="editPicture" />
        <SearchPane v-if="side === 'search'" :key="searched.turn" class="min-h-0 flex-1" :store="store" :start="searched.text" :replace="searched.replacing" />
        <CodePane v-if="side === 'code'" class="min-h-0 flex-1" :lines="outline.lines.value" :inside="outline.inside.value" :answer="engine.answer.value" :path="store.code.active" :reads="reads()" @go="engine.go($event)" @close="engine.answer.value = null" />
        <div v-if="side === 'changes'" class="flex min-h-0 flex-1 flex-col">
          <p v-if="!letters.size" class="px-4 py-3 text-[13px] text-muted-foreground">Nothing changed since the last commit.</p>
          <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto py-1.5">
            <button v-for="[path, change] in changed" :key="path" type="button" class="flex h-7 w-full items-center gap-2 px-3 text-left text-[13px] hover:bg-accent/60" :class="compared?.path === path && 'bg-selected'" :title="path" @click="compareGit(path)">
              <FileIcon :path="path" /><span class="min-w-0 truncate">{{ baseName(path) }}</span><span class="min-w-0 flex-1 truncate text-xs text-faint">{{ folderOf(path) }}</span><ChangeLetter :change="change" />
            </button>
          </div>
          <div v-if="letters.size" class="shrink-0 border-t p-3"><Button size="sm" class="w-full" @click="review">Review and commit</Button></div>
        </div>
      </aside>
      <Splitter v-show="sideShown" v-model="treeWidth" side="left" :min="180" :max="480" label="Width of the files" />

      <div class="flex min-w-0 flex-1 flex-col">
        <EditorTabs v-if="store.code.tabs.length" ref="tabs" :store="store" />
        <CodeBar v-if="file" :path="file.path" :inside="outline.inside.value" :choice="editorChoice" :can-back="engine.canBack.value" :can-forward="engine.canForward.value" @back="engine.back()" @forward="engine.forward()" @go="engine.go($event)" @outside="outside" />
        <div class="relative min-h-0 flex-1 bg-card">
          <div v-if="compared" class="flex h-full min-h-0 flex-col">
            <div class="flex h-9 shrink-0 items-center gap-2 border-b bg-muted/50 pl-4 pr-1.5 text-[13px]">
              <span class="truncate font-mono text-[12px]">{{ compared.path }}</span><span class="shrink-0 text-xs text-faint">{{ compared.title }}</span><span class="flex-1" />
              <Button size="sm" variant="ghost" class="h-7" @click="store.open(compared.path).then(() => (compared = null))">Open the file</Button>
              <Button size="sm" variant="ghost" class="h-7 w-7 px-0" aria-label="Close the comparison" @click="compared = null"><X /></Button>
            </div>
            <DiffView v-if="'before' in compared" class="flex-1" :path="compared.path" :before="compared.before" :after="compared.after" />
            <div v-else class="min-h-0 flex-1 overflow-auto"><DiffLines :diff="compared.diff" mode="unified" /></div>
          </div>
          <template v-else-if="file">
            <div v-if="file.conflict" class="flex items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-2 text-[13px]" role="alert" data-testid="conflict">
              <TriangleAlert class="size-4 shrink-0 text-warning" /><span class="flex-1">Something else changed this file after you opened it.</span>
              <Button size="sm" variant="outline" class="h-7" @click="store.reload(file.path)">Take theirs</Button><Button size="sm" variant="outline" class="h-7" @click="save(true)">Keep mine</Button>
            </div>
            <ContextMenuRoot v-if="file.state === 'text'">
              <ContextMenuTrigger as-child>
                <div :class="file.conflict ? 'h-[calc(100%-45px)]' : 'h-full'"><CodeEditor ref="editor" :store="store" :file="file" :mistake="mistake" :assistant="assistant" @move="at = $event" /></div>
              </ContextMenuTrigger>
              <ContextMenuPortal>
                <ContextMenuContent class="z-[60] min-w-64 border bg-popover p-1 text-popover-foreground shadow-md" data-testid="text-menu" @close-auto-focus.prevent>
                  <template v-if="inText">
                    <ContextMenuItem v-for="[id, label] in MENU" :key="id" :class="ITEM" @select="runId(id)">{{ label }}<kbd class="ml-auto font-mono text-xs text-faint">{{ key(id) }}</kbd></ContextMenuItem>
                    <ContextMenuSeparator class="my-1 h-px bg-border" />
                  </template>
                  <ContextMenuItem :class="ITEM" @select="clip('cut')">Cut<kbd class="ml-auto font-mono text-xs text-faint">{{ key("cut") }}</kbd></ContextMenuItem>
                  <ContextMenuItem :class="ITEM" @select="clip('copy')">Copy<kbd class="ml-auto font-mono text-xs text-faint">{{ key("copy") }}</kbd></ContextMenuItem>
                  <ContextMenuItem :class="ITEM" @select="clip('paste')">Paste<kbd class="ml-auto font-mono text-xs text-faint">{{ mac ? "⌘V" : "Ctrl+V" }}</kbd></ContextMenuItem>
                  <ContextMenuSeparator class="my-1 h-px bg-border" />
                  <ContextMenuItem :class="ITEM" @select="runId('assistant')">Give it to the assistant<kbd class="ml-auto font-mono text-xs text-faint">{{ key("assistant") }}</kbd></ContextMenuItem>
                  <ContextMenuItem :class="ITEM" @select="runId('outside')">Open in {{ editorChoice.kind === "ide" ? editorChoice.label : "your text editor" }}<kbd class="ml-auto font-mono text-xs text-faint">{{ key("outside") }}</kbd></ContextMenuItem>
                  <ContextMenuItem :class="ITEM" @select="runId('commands')">All the commands<kbd class="ml-auto font-mono text-xs text-faint">{{ key("commands") }}</kbd></ContextMenuItem>
                </ContextMenuContent>
              </ContextMenuPortal>
            </ContextMenuRoot>
            <ImagePreview v-else-if="file.state === 'image'" :site="name" :path="file.path" :turn="file.turn" @edit="editPicture" />
            <p v-else-if="file.state === 'loading'" class="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"><Spinner class="size-4" /> Opening…</p>
            <div v-else class="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-sm text-muted-foreground"><p class="max-w-md">{{ file.message }}</p><Button size="sm" variant="outline" @click="store.close(file.path)">Close the tab</Button></div>
          </template>
          <div v-else class="flex h-full items-center justify-center" data-testid="code-empty">
            <dl class="grid grid-cols-[auto_auto] items-center gap-x-6 gap-y-2.5 text-[13px] text-muted-foreground">
              <template v-for="[id, label] in START" :key="id">
                <dt><button type="button" class="hover:text-foreground hover:underline" @click="runId(id)">{{ id === "outside" && editorChoice.kind === "ide" ? `Open the site in ${editorChoice.label}` : label }}</button></dt><dd class="font-mono text-xs text-faint">{{ key(id) }}</dd>
              </template>
            </dl>
          </div>
        </div>
        <template v-if="dock && shells.shells.list.length">
          <Splitter v-model="dockHeight" side="bottom" :min="120" :max="560" label="Height of the terminals" />
          <TerminalDock class="shrink-0" :style="{ height: `${dockHeight}px` }" :store="shells" :code="store" :framework="site.framework ?? null" @hide="dock = false" />
        </template>
      </div>

      <template v-if="chatShown">
        <Splitter v-if="!narrow" v-model="chatWidth" side="right" :min="300" :max="640" label="Width of the assistant" />
        <ChatPanel ref="chat" class="shrink-0" :class="narrow && 'absolute inset-y-0 right-0 z-20 max-w-full border-l shadow-xl'" :style="{ width: `${chatWidth}px` }" :site="site" :store="chats" :code="store" :letters="letters.size" @hide="chatShown = false" @compare="compareKept" @file="(path, line) => engine.go({ path, line: line ?? undefined })" @review="review" />
      </template>
    </div>

    <footer class="flex h-7 shrink-0 items-center border-t bg-muted/60 px-1.5 text-xs text-muted-foreground">
      <button v-if="branch" type="button" :class="STATUS" title="Git" @click="review">{{ branch }}</button>
      <span v-if="waiting" class="px-2 text-foreground" role="status" data-testid="waiting-key">{{ waiting }} was pressed. Waiting for the second key</span>
      <span v-if="engine.reading.value" class="flex items-center gap-1.5 px-2"><Spinner class="size-3" />Reading the code</span>
      <span v-if="saving" class="flex items-center gap-1.5 px-2"><Spinner class="size-3" />Saving</span>
      <button v-if="mistake && file" type="button" :class="cn(STATUS, 'min-w-0 text-destructive hover:text-destructive')" data-testid="php-mistake" @click="store.open(file.path, { line: mistake.line })"><TriangleAlert class="size-3 shrink-0" /><span class="truncate">Line {{ mistake.line }}: {{ mistake.message }}</span></button>
      <span class="flex-1" />
      <template v-if="file?.state === 'text' && !compared">
        <button type="button" :class="STATUS" :title="`Go to a line ${key('goToLine')}`" @click="runId('goToLine')">{{ at.line }}:{{ at.column }}</button>
        <button type="button" :class="[STATUS, wrapLines && 'text-foreground']" :aria-pressed="wrapLines" :title="`Wrap long lines ${key('wrap')}`" @click="wrapLines = !wrapLines"><WrapText class="size-3.5" /></button>
        <template v-if="groupOf(file.path)">
          <button type="button" :class="STATUS" :title="`Lay out the code ${key('format')}`" data-testid="format" @click="layOut(file.path)"><WandSparkles class="size-3.5" />Format</button>
          <label :class="[STATUS, 'cursor-pointer']" :title="`Lay out ${languageOf(file.path)} each time it is saved`"><input v-model="onSave" type="checkbox" class="accent-[hsl(var(--brand))]" data-testid="format-on-save" />on save</label>
          <button type="button" :class="[STATUS, '!px-1']" aria-label="How the code is laid out" title="How the code is laid out" data-testid="format-how" @click="formatShown = true"><SlidersHorizontal class="size-3.5" /></button>
        </template>
        <span class="px-2">{{ languageOf(file.path) }}</span>
      </template>
      <button type="button" :class="STATUS" aria-label="Keyboard shortcuts of the editor" :title="`Keyboard shortcuts of the editor ${key('keys')}`" data-testid="show-keys" @click="keysShown = true"><Keyboard class="size-3.5" /></button>
      <button type="button" :class="[STATUS, dock && 'text-foreground']" :aria-pressed="dock" data-testid="toggle-dock" :title="`Terminal ${key('dock')}`" @click="toggleDock"><SquareTerminal class="size-3.5" />Terminal</button>
      <button type="button" :class="[STATUS, chatShown && 'text-foreground']" :aria-pressed="chatShown" data-testid="toggle-chat" :title="`Assistant ${key('assistant')}`" @click="chatShown = !chatShown"><component :is="chatShown ? Sparkles : PanelRightOpen" class="size-3.5" />Assistant</button>
    </footer>
    <QuickOpen v-model:open="quick.open" :mode="quick.mode" :store="store" :engine="engine" :lines="outline.lines.value" :can="can" @run="run" />
    <ChangeDialog :engine="engine" @closed="editor?.focus()" />
    <ActionMenu v-if="menu" :actions="menu.actions" :at="menu.at" @choose="chosen" @close="(menu = null), editor?.focus()" />
    <KeysDialog v-model:open="keysShown" />
    <Modal v-model:open="formatShown" title="How the code is laid out" size="lg"><FormatSettings :site="name" :start="textPath ? groupOf(textPath)?.id : undefined" /></Modal>
  </div>
</template>
