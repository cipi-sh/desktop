<script setup lang="ts">
import { Files, GitCompare, PanelRightOpen, Search, Sparkles, SquareTerminal, TriangleAlert, WandSparkles, WrapText, X } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";

import ChangeLetter from "@/areas/git/components/ChangeLetter.vue";
import { gitDiff, type FileDiff } from "@/areas/git/api";
import DiffLines from "@/areas/git/components/DiffLines.vue";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { cn } from "@/lib/utils";

import { checkPhp, formatFile, keptFile } from "../api";
import ChatPanel from "../assistant/ChatPanel.vue";
import { useChats } from "../assistant/useChats";
import { contextOf, everyday } from "../assistant/words";
import Splitter from "../components/Splitter.vue";
import CodeEditor from "./CodeEditor.vue";
import DiffView from "./DiffView.vue";
import EditorTabs from "./EditorTabs.vue";
import FileIcon from "./FileIcon.vue";
import FileTree from "./FileTree.vue";
import ImagePreview from "./ImagePreview.vue";
import { languageOf } from "./languages";
import { baseName, folderOf } from "./paths";
import QuickOpen from "./QuickOpen.vue";
import SearchPane from "./SearchPane.vue";
import { chatShown, chatWidth, dockHeight, formatOnSave, treeWidth, wrapLines } from "./settings";
import TerminalDock from "./TerminalDock.vue";
import { isDirty, useCode } from "./useCode";
import { useGitLetters } from "./useGitLetters";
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
  ([site, url]) => chats.settle({ root: site.document_root, context: contextOf(site, url), everyday: everyday(site.framework) }),
  { immediate: true },
);

const side = ref<"files" | "search" | "changes">("files");
const searched = ref("");
const quick = ref(false);
const dock = ref(shells.shells.list.length > 0 && shells.shells.active !== null);
const chat = ref<InstanceType<typeof ChatPanel> | null>(null);
const tabs = ref<InstanceType<typeof EditorTabs> | null>(null);
const at = ref({ line: 1, column: 1, selected: "" });
const mistakes = ref(new Map<string, { line: number; message: string }>());

const file = computed(() => store.find(store.code.active));
const mistake = computed(() => (file.value ? (mistakes.value.get(file.value.path) ?? null) : null));
const changed = computed(() => [...letters.value].sort(([a], [b]) => a.localeCompare(b)));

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
async function save(anyway = false): Promise<void> {
  const now = file.value;
  if (!now || now.state !== "text" || saving.value) return;
  const { path } = now;
  saving.value = true;
  try {
    await store.save(path, anyway);
    if (formatOnSave.value) await layOut(path, true);
    await check(path);
    void refresh();
  } catch (e) {
    const { code, message } = e as IpcError;
    if (code !== "changed") toast.error(`Couldn't save ${baseName(path)}`, message);
  } finally {
    saving.value = false;
  }
}
async function check(path: string): Promise<void> {
  if (languageOf(path) !== "PHP") return;
  const found = await checkPhp(name, path).catch(() => null);
  const next = new Map(mistakes.value);
  if (found) next.set(path, found);
  else next.delete(path);
  mistakes.value = next;
}
async function layOut(path: string, quiet = false): Promise<void> {
  try {
    if (isDirty(store.find(path) ?? { state: "gone" } as never)) await store.save(path);
    await formatFile(name, path);
    await store.look();
  } catch (e) {
    const { code, message } = e as IpcError;
    if (!quiet || code !== "no_tool") toast.error(`Couldn't tidy ${baseName(path)}`, message);
  }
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

// ── the assistant ──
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
// Told when it waits for the user, or is done, and they are elsewhere.
watch(
  () => Object.values(chats.chats.open).map((c) => [c.id, c.state] as const),
  (now, before) => {
    const was = new Map(before);
    for (const [id, state] of now) {
      if (was.get(id) !== "working" || (state === "working")) continue;
      if (document.hasFocus() && chatShown.value && chats.chats.active === id) continue;
      if (!document.hasFocus()) void import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().requestUserAttention(w.UserAttentionType.Informational)).catch(() => {});
      const title = chats.chats.open[id]?.title ?? "";
      toast.info(state === "waiting" ? "The assistant waits for you" : state === "failed" ? "The assistant stopped" : "The assistant is done", title);
    }
    // What it changed is on the disk already.
    void store.look();
    void refresh();
  },
);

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

const mac = isMac();
const key = (k: string, shift = false): string => formatChord({ mod: true, shift, key: k }, mac);
function onKeydown(event: KeyboardEvent): void {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  // ^` is what other editors use on every system.
  if (event.ctrlKey && event.code === "Backquote") return take(event, () => void toggleDock());
  if (!mod || event.altKey) return;
  const inTerminal = (event.target as HTMLElement).closest?.("[data-terminal]");
  const pressed = event.key.toLowerCase();
  if (inTerminal && !mac) return;
  if (pressed === "p" && !event.shiftKey) take(event, () => (quick.value = true));
  else if (pressed === "f" && event.shiftKey) take(event, () => ((searched.value = at.value.selected.includes("\n") ? "" : at.value.selected), (side.value = "search")));
  else if (pressed === "e" && event.shiftKey) take(event, () => (side.value = "files"));
  else if (pressed === "w" && !event.shiftKey && store.code.active) take(event, () => tabs.value?.closeActive());
  else if (pressed === "l" && !event.shiftKey) take(event, giveSelection);
  else if (pressed === "s" && !event.shiftKey) take(event, () => void save());
}
function take(event: KeyboardEvent, run: () => void): void {
  event.preventDefault();
  event.stopPropagation();
  run();
}
let stop: () => void = () => {};
let forget: () => void = () => {};
onMounted(() => {
  stop = store.follow();
  forget = registerViewActions({ refresh: () => void store.look() });
  window.addEventListener("keydown", onKeydown, true);
});
onUnmounted(() => {
  stop();
  forget();
  window.removeEventListener("keydown", onKeydown, true);
});

const SIDE = "grid h-9 flex-1 place-items-center border-b-2 border-transparent text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground";
const STATUS = "flex h-full items-center gap-1.5 px-2 hover:bg-accent hover:text-foreground";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="code-view">
    <div class="flex min-h-0 flex-1">
      <aside class="flex min-h-0 shrink-0 flex-col bg-background" :style="{ width: `${treeWidth}px` }">
        <div role="tablist" aria-label="Side panel" class="flex h-9 shrink-0 border-b">
          <button type="button" role="tab" :class="SIDE" :aria-selected="side === 'files'" aria-label="Files" :title="`Files ${key('e', true)}`" @click="side = 'files'"><Files class="size-4" /></button>
          <button type="button" role="tab" :class="SIDE" :aria-selected="side === 'search'" aria-label="Search" :title="`Search ${key('f', true)}`" data-testid="side-search" @click="side = 'search'"><Search class="size-4" /></button>
          <button v-if="repository" type="button" role="tab" :class="[SIDE, 'relative']" :aria-selected="side === 'changes'" aria-label="Changes" title="What changed since the last commit" data-testid="side-changes" @click="side = 'changes'">
            <GitCompare class="size-4" /><span v-if="letters.size" class="absolute right-2 top-1 bg-live px-1 text-[10px] font-semibold leading-4 text-black">{{ letters.size > 99 ? "99+" : letters.size }}</span>
          </button>
        </div>
        <FileTree v-show="side === 'files'" class="min-h-0 flex-1" :store="store" :root="root" :letters="letters" assistant @terminal="terminal" @mention="tell" @picture="editPicture" />
        <SearchPane v-if="side === 'search'" class="min-h-0 flex-1" :store="store" :start="searched" />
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
      <Splitter v-model="treeWidth" side="left" :min="180" :max="480" label="Width of the files" />

      <div class="flex min-w-0 flex-1 flex-col">
        <EditorTabs v-if="store.code.tabs.length" ref="tabs" :store="store" />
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
            <CodeEditor v-if="file.state === 'text'" :store="store" :file="file" :mistake="mistake" :class="file.conflict && '!h-[calc(100%-45px)]'" @save="save()" @move="at = $event" />
            <ImagePreview v-else-if="file.state === 'image'" :site="name" :path="file.path" :turn="file.turn" @edit="editPicture" />
            <p v-else-if="file.state === 'loading'" class="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"><Spinner class="size-4" /> Opening…</p>
            <div v-else class="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-sm text-muted-foreground"><p class="max-w-md">{{ file.message }}</p><Button size="sm" variant="outline" @click="store.close(file.path)">Close the tab</Button></div>
          </template>
          <div v-else class="flex h-full items-center justify-center" data-testid="code-empty">
            <dl class="grid grid-cols-[auto_auto] items-center gap-x-6 gap-y-2.5 text-[13px] text-muted-foreground">
              <dt><button type="button" class="hover:text-foreground hover:underline" @click="quick = true">Go to a file</button></dt><dd class="font-mono text-xs text-faint">{{ key("p") }}</dd>
              <dt><button type="button" class="hover:text-foreground hover:underline" @click="side = 'search'">Search in every file</button></dt><dd class="font-mono text-xs text-faint">{{ key("f", true) }}</dd>
              <dt><button type="button" class="hover:text-foreground hover:underline" @click="toggleDock">Terminal</button></dt><dd class="font-mono text-xs text-faint">{{ mac ? "⌃`" : "Ctrl+`" }}</dd>
              <dt><button type="button" class="hover:text-foreground hover:underline" @click="tell('', true)">Ask the assistant</button></dt><dd class="font-mono text-xs text-faint">{{ key("l") }}</dd>
            </dl>
          </div>
        </div>
        <template v-if="dock && shells.shells.list.length">
          <Splitter v-model="dockHeight" side="bottom" :min="120" :max="560" label="Height of the terminals" />
          <TerminalDock class="shrink-0" :style="{ height: `${dockHeight}px` }" :store="shells" :code="store" :framework="site.framework ?? null" @hide="dock = false" />
        </template>
      </div>

      <template v-if="chatShown">
        <Splitter v-model="chatWidth" side="right" :min="300" :max="640" label="Width of the assistant" />
        <ChatPanel ref="chat" class="shrink-0" :style="{ width: `${chatWidth}px` }" :site="site" :store="chats" :code="store" :letters="letters.size" @hide="chatShown = false" @compare="compareKept" @file="(path, line) => store.open(path, { line })" @review="review" />
      </template>
    </div>

    <footer class="flex h-7 shrink-0 items-center border-t bg-muted/60 px-1.5 text-xs text-muted-foreground">
      <button v-if="branch" type="button" :class="STATUS" title="Git" @click="review">{{ branch }}</button>
      <span v-if="saving" class="flex items-center gap-1.5 px-2"><Spinner class="size-3" />Saving</span>
      <button v-if="mistake && file" type="button" :class="cn(STATUS, 'min-w-0 text-destructive hover:text-destructive')" data-testid="php-mistake" @click="store.open(file.path, { line: mistake.line })"><TriangleAlert class="size-3 shrink-0" /><span class="truncate">Line {{ mistake.line }}: {{ mistake.message }}</span></button>
      <span class="flex-1" />
      <template v-if="file?.state === 'text' && !compared">
        <span class="px-2">{{ at.line }}:{{ at.column }}</span>
        <button type="button" :class="[STATUS, wrapLines && 'text-foreground']" :aria-pressed="wrapLines" title="Wrap long lines (Alt+Z)" @click="wrapLines = !wrapLines"><WrapText class="size-3.5" /></button>
        <button type="button" :class="STATUS" title="Tidy the code with Pint or Prettier, if the site has it" @click="layOut(file.path)"><WandSparkles class="size-3.5" />Tidy</button>
        <label :class="[STATUS, 'cursor-pointer']" title="Tidy the code each time it is saved"><input v-model="formatOnSave" type="checkbox" class="accent-[hsl(var(--brand))]" />on save</label>
        <span class="px-2">{{ languageOf(file.path) }}</span>
      </template>
      <button type="button" :class="[STATUS, dock && 'text-foreground']" :aria-pressed="dock" data-testid="toggle-dock" :title="`Terminal ${mac ? '⌃`' : 'Ctrl+`'}`" @click="toggleDock"><SquareTerminal class="size-3.5" />Terminal</button>
      <button type="button" :class="[STATUS, chatShown && 'text-foreground']" :aria-pressed="chatShown" data-testid="toggle-chat" :title="`Assistant ${key('l')}`" @click="chatShown = !chatShown"><component :is="chatShown ? Sparkles : PanelRightOpen" class="size-3.5" />Assistant</button>
    </footer>
    <QuickOpen v-model:open="quick" :store="store" />
  </div>
</template>
