<script setup lang="ts">
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Clipboard,
  Download,
  Eye,
  EyeOff,
  FilePen,
  FilePlus,
  FolderOpen,
  FolderPlus,
  FolderUp,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SquareTerminal,
  Trash2,
  Upload,
} from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { pickDirectory, type IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";
import { cn, humaniseBytes } from "@/lib/utils";

import type { FileEntry } from "../api";
import type { FilesStore } from "../files";
import { useFileDrop } from "../fileDrop";
import { crumbs, dateLabel, isFolder, joinPath, nameProblem, permissions, plural, type SortKey } from "../lib";
import type { Session } from "../sessions";
import { showHidden } from "../settings";
import { useTransfers } from "../transfers";
import ConflictDialog from "./ConflictDialog.vue";
import ContextMenu, { type MenuEntry } from "./ContextMenu.vue";
import DeleteFilesDialog from "./DeleteFilesDialog.vue";
import FileEditor from "./FileEditor.vue";
import FileIcon from "./FileIcon.vue";
import PermissionsDialog from "./PermissionsDialog.vue";
import TransfersPanel from "./TransfersPanel.vue";

/** The files of a server, one folder at a time. */
const props = defineProps<{ session: Session; files: FilesStore }>();
const emit = defineEmits<{ terminal: [string] }>();

const toast = useToast();
const transfers = useTransfers();
const state = props.files.state;

const COLUMNS =
  "grid grid-cols-[minmax(160px,1fr)_72px_100px_76px] items-center gap-4 lg:grid-cols-[minmax(180px,1fr)_84px_132px_92px_minmax(0,120px)] lg:gap-5";
const HEADS: { key: SortKey; label: string; class?: string }[] = [
  { key: "name", label: "Name" },
  { key: "size", label: "Size", class: "justify-end" },
  { key: "modified", label: "Changed" },
  { key: "mode", label: "Permissions" },
];

const root = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const rows = computed(() => props.files.shown());
const live = computed(() => props.session.state === "open");
const hiddenCount = computed(() => state.entries.filter((e) => e.name.startsWith(".")).length);

// ── selection ──
const chosen = computed(() => state.entries.filter((e) => state.selected.includes(e.path)));
let anchor = "";
function pick(entry: FileEntry, event: MouseEvent | KeyboardEvent): void {
  if (event.shiftKey && anchor) {
    const at = rows.value.findIndex((e) => e.path === anchor);
    const to = rows.value.findIndex((e) => e.path === entry.path);
    if (at >= 0) state.selected = rows.value.slice(Math.min(at, to), Math.max(at, to) + 1).map((e) => e.path);
    return;
  }
  anchor = entry.path;
  if (event.metaKey || event.ctrlKey) {
    state.selected = state.selected.includes(entry.path)
      ? state.selected.filter((p) => p !== entry.path)
      : [...state.selected, entry.path];
  } else state.selected = [entry.path];
}
function pickForMenu(event: MouseEvent): void {
  const path = (event.target as HTMLElement).closest<HTMLElement>("[data-path]")?.dataset.path;
  if (!path) state.selected = [];
  else if (!state.selected.includes(path)) state.selected = [path];
}

function openEntry(entry: FileEntry): void {
  if (isFolder(entry)) void props.files.go(entry.path);
  else void props.files.read(entry);
}

// ── naming ──
const naming = ref<{ entry: FileEntry | null; folder: boolean; name: string } | null>(null);
const namingProblem = ref("");
const nameField = ref<HTMLInputElement[] | HTMLInputElement | null>(null);
function beginNaming(entry: FileEntry | null, folder = false): void {
  naming.value = { entry, folder, name: entry?.name ?? "" };
  namingProblem.value = "";
  void nextTick(() => {
    const field = Array.isArray(nameField.value) ? nameField.value[0] : nameField.value;
    field?.focus();
    const dot = entry && !isFolder(entry) ? entry.name.lastIndexOf(".") : -1;
    field?.setSelectionRange(0, dot > 0 ? dot : (entry?.name.length ?? 0));
  });
}
async function endNaming(keep: boolean): Promise<void> {
  const now = naming.value;
  if (!now) return;
  const name = now.name.trim();
  if (!keep || name === (now.entry?.name ?? "")) {
    naming.value = null;
    list.value?.focus();
    return;
  }
  const problem = nameProblem(name, state.entries.filter((e) => e.path !== now.entry?.path).map((e) => e.name));
  if (problem) {
    namingProblem.value = problem;
    return;
  }
  naming.value = null;
  try {
    if (now.entry) await props.files.rename(now.entry, name);
    else await props.files.create(name, now.folder);
    state.selected = [joinPath(state.path, name)];
    list.value?.focus();
  } catch (e) {
    toast.error(now.entry ? `Couldn't rename ${now.entry.name}` : `Couldn't make ${name}`, (e as IpcError).message);
  }
}

// ── address ──
const typing = ref<string | null>(null);
const address = ref<HTMLInputElement | null>(null);
const trail = computed(() => crumbs(state.path));
const path = ref<HTMLElement | null>(null);
/** A path that does not fit shows its end: that is where the user is. */
watch([trail, path], () => path.value?.scrollTo({ left: path.value.scrollWidth }), { flush: "post" });
function editAddress(): void {
  typing.value = state.path;
  void nextTick(() => address.value?.select());
}
async function goTyped(): Promise<void> {
  const path = typing.value?.trim();
  if (!path) typing.value = null;
  else if (await props.files.go(path.startsWith("~") ? path.replace(/^~/, state.home) : path)) typing.value = null;
}

// ── moving files ──
const deleting = ref(false);
const changingMode = ref(false);
async function attempt(what: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (e) {
    toast.error(what, (e as IpcError).message);
  }
}
async function upload(folders: boolean): Promise<void> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ multiple: true, directory: folders });
  const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
  await attempt("Couldn't upload", () => transfers.upload(props.session, paths, state.path));
}
async function download(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const folder = await pickDirectory(await downloads());
  if (!folder) return;
  await attempt("Couldn't download", () => transfers.download(props.session, paths, folder));
}
async function downloads(): Promise<string | undefined> {
  const { downloadDir } = await import("@tauri-apps/api/path");
  return downloadDir().catch(() => undefined);
}
const { over, target } = useFileDrop(root, (paths, folder) => {
  if (live.value && !state.open) {
    void attempt("Couldn't upload", () => transfers.upload(props.session, paths, folder ?? state.path));
  }
});
const landing = computed(() => {
  if (!over.value || state.open) return "";
  return target.value ? target.value : state.path;
});

const menu = computed<MenuEntry[]>(() => {
  const some = chosen.value;
  const one = some.length === 1 ? some[0] : null;
  if (!some.length) {
    return [
      { label: "New folder", icon: FolderPlus, run: () => beginNaming(null, true) },
      { label: "New file", icon: FilePlus, run: () => beginNaming(null) },
      { label: "Upload files", icon: Upload, run: () => void upload(false), apart: true },
      { label: "Open a terminal here", icon: SquareTerminal, run: () => emit("terminal", state.path) },
      { label: "Refresh", icon: RefreshCw, run: () => void props.files.refresh(), apart: true },
    ];
  }
  return [
    ...(one
      ? [{ label: isFolder(one) ? "Open" : "View and edit", icon: isFolder(one) ? FolderOpen : FilePen, run: () => openEntry(one) }]
      : []),
    ...(one && isFolder(one)
      ? [{ label: "Open a terminal here", icon: SquareTerminal, run: () => emit("terminal", one.path) }]
      : []),
    { label: "Download", icon: Download, run: () => void download(some.map((e) => e.path)) },
    ...(one ? [{ label: "Rename", icon: Pencil, run: () => beginNaming(one), apart: true }] : []),
    { label: "Permissions", icon: LockKeyhole, run: () => (changingMode.value = true) },
    {
      label: one ? "Copy path" : "Copy paths",
      icon: Clipboard,
      run: () => void copyWithToast(some.map((e) => e.path).join("\n"), { title: one ? "Copied the path" : "Copied the paths" }),
    },
    { label: "Delete", icon: Trash2, run: () => (deleting.value = true), danger: true, apart: true },
  ];
});

function step(by: number, event: KeyboardEvent): void {
  if (!rows.value.length) return;
  const last = state.selected[state.selected.length - 1];
  const at = rows.value.findIndex((e) => e.path === last);
  const next = rows.value[Math.min(rows.value.length - 1, Math.max(0, at < 0 ? 0 : at + by))];
  pick(next, event);
  void nextTick(() =>
    list.value?.querySelector(`[data-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: "nearest" }),
  );
}
function onKeydown(event: KeyboardEvent): void {
  if (naming.value || event.target !== list.value) return;
  const mod = event.metaKey || event.ctrlKey;
  const one = chosen.value.length === 1 ? chosen.value[0] : null;
  if (event.key === "ArrowDown") step(1, event);
  else if (event.key === "ArrowUp" && mod) props.files.up();
  else if (event.key === "ArrowUp") step(-1, event);
  else if (event.key === "Enter" && one) openEntry(one);
  else if (event.key === "F2" && one) beginNaming(one);
  else if (event.key === "Backspace" && !mod) props.files.up();
  else if ((event.key === "Delete" || (event.key === "Backspace" && mod)) && chosen.value.length) deleting.value = true;
  else if (mod && event.key.toLowerCase() === "a") state.selected = rows.value.map((e) => e.path);
  else if (event.key === "Escape") state.selected = [];
  else return;
  event.preventDefault();
}

function sortBy(key: SortKey): void {
  state.sort =
    state.sort.key === key
      ? { key, descending: !state.sort.descending }
      : { key, descending: key === "size" || key === "modified" };
}

const filter = ref<HTMLInputElement | null>(null);
defineExpose({ find: () => filter.value?.focus(), refresh: () => void props.files.refresh() });

watch(
  () => state.path,
  () => {
    naming.value = null;
    anchor = "";
    if (list.value) list.value.scrollTop = 0;
  },
);
onMounted(() => list.value?.focus());
onUnmounted(() => (naming.value = null));

const chosenSize = computed(() => chosen.value.reduce((sum, e) => sum + (isFolder(e) ? 0 : e.size), 0));
</script>

<template>
  <div ref="root" class="flex h-full min-h-0 flex-col" data-testid="ssh-files">
    <FileEditor
      v-if="state.open"
      :session="session"
      :files="files"
      :file="state.open"
      @download="download([$event])"
    />
    <template v-else>
      <div class="flex h-11 shrink-0 items-center gap-1 border-b pl-2 pr-3">
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          aria-label="Back"
          title="Back"
          :disabled="!state.past.length || !live"
          @click="files.back"
        >
          <ArrowLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          aria-label="Forward"
          title="Forward"
          :disabled="!state.future.length || !live"
          @click="files.forward"
        >
          <ArrowRight />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          aria-label="Up one folder"
          title="Up one folder"
          :disabled="state.path === '/' || !live"
          @click="files.up"
        >
          <ArrowUp />
        </Button>
        <form v-if="typing !== null" class="min-w-0 flex-1" @submit.prevent="goTyped">
          <input
            ref="address"
            v-model="typing"
            class="h-8 w-full border border-input bg-card px-2.5 font-mono text-[13px] outline-none focus:border-ring"
            aria-label="Folder"
            spellcheck="false"
            @keydown.esc.prevent="typing = null"
            @blur="typing = null"
          />
        </form>
        <nav
          v-else
          ref="path"
          class="flex h-8 min-w-0 flex-1 cursor-text items-center overflow-hidden pl-1 font-mono text-[13px]"
          aria-label="Folder"
          title="Click to type a path"
          @click.self="editAddress"
        >
          <template v-for="(crumb, i) in trail" :key="crumb.path">
            <span v-if="i > 1" class="shrink-0 text-faint" aria-hidden="true">/</span>
            <button
              type="button"
              :class="
                cn(
                  'max-w-[200px] shrink-0 truncate px-1 py-0.5 hover:bg-accent',
                  i === trail.length - 1 ? 'font-semibold' : 'text-muted-foreground',
                )
              "
              :aria-current="i === trail.length - 1 ? 'location' : undefined"
              :disabled="!live"
              @click="files.go(crumb.path)"
            >
              {{ crumb.name }}
            </button>
          </template>
          <Spinner v-if="state.loading" class="ml-2 !size-3.5" />
        </nav>
        <div class="relative ml-2 w-28 shrink-0 lg:w-40">
          <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
          <input
            ref="filter"
            v-model="state.query"
            class="h-8 w-full border border-input bg-card pl-8 pr-2 text-[13px] outline-none placeholder:text-faint focus:border-ring"
            placeholder="Filter"
            aria-label="Filter this folder"
            @keydown.esc="state.query = ''"
            @keydown.down.prevent="list?.focus()"
          />
        </div>
        <Button
          variant="ghost"
          size="icon"
          class="size-8 shrink-0"
          :aria-pressed="showHidden"
          :aria-label="showHidden ? 'Hide hidden files' : 'Show hidden files'"
          :title="showHidden ? 'Hide hidden files' : 'Show hidden files'"
          @click="showHidden = !showHidden"
        >
          <component :is="showHidden ? Eye : EyeOff" :class="showHidden ? 'text-brand' : 'text-muted-foreground'" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="size-8 shrink-0 text-muted-foreground"
          aria-label="Refresh"
          title="Refresh"
          :disabled="!live"
          @click="files.refresh"
        >
          <RefreshCw />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="outline" size="sm" class="ml-1 shrink-0" title="New file or folder" :disabled="!live">
              <Plus /> <span class="sr-only lg:not-sr-only">New</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-44">
            <DropdownMenuItem @select="beginNaming(null, true)"><FolderPlus class="size-4" /> Folder</DropdownMenuItem>
            <DropdownMenuItem @select="beginNaming(null)"><FilePlus class="size-4" /> File</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="outline" size="sm" class="shrink-0" title="Upload" :disabled="!live">
              <Upload /> <span class="sr-only lg:not-sr-only">Upload</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-44">
            <DropdownMenuItem @select="upload(false)"><Upload class="size-4" /> Files</DropdownMenuItem>
            <DropdownMenuItem @select="upload(true)"><FolderUp class="size-4" /> Folders</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div
        v-if="state.error && state.path"
        class="flex shrink-0 items-center gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-[13px] text-destructive"
        role="alert"
      >
        <span class="min-w-0 flex-1">{{ state.error }}</span>
        <button type="button" class="shrink-0 text-xs font-medium underline" @click="state.error = ''">Dismiss</button>
      </div>

      <AsyncState
        :loading="!state.path && !state.error"
        :error="state.path ? null : state.error"
        pad="flex-1 py-12"
        @retry="files.go(null)"
      >
        <div :class="cn(COLUMNS, 'h-8 shrink-0 border-b px-4 text-xs text-muted-foreground')">
          <button
            v-for="head in HEADS"
            :key="head.key"
            type="button"
            :class="cn('flex items-center gap-1 text-left hover:text-foreground', head.class, state.sort.key === head.key && 'font-semibold text-foreground')"
            @click="sortBy(head.key)"
          >
            {{ head.label }}
            <ArrowUp
              v-if="state.sort.key === head.key"
              :class="cn('size-3', state.sort.descending && 'rotate-180')"
              :aria-label="state.sort.descending ? 'descending' : 'ascending'"
            />
          </button>
          <span class="hidden lg:block">Owner</span>
        </div>
        <ContextMenu :entries="menu" :disabled="!live">
          <div
            ref="list"
            class="min-h-0 flex-1 overflow-y-auto pb-2 outline-none"
            role="listbox"
            aria-multiselectable="true"
            :aria-label="state.path"
            tabindex="0"
            @keydown="onKeydown"
            @contextmenu="pickForMenu"
            @click.self="state.selected = []"
          >
            <div v-if="naming && !naming.entry" :class="cn(COLUMNS, 'h-9 px-4 text-[13px]')">
              <span class="col-span-3 flex items-center gap-2.5">
                <component :is="naming.folder ? FolderPlus : FilePlus" class="size-4 shrink-0 text-muted-foreground" />
                <input
                  ref="nameField"
                  v-model="naming.name"
                  class="h-7 w-64 border border-ring bg-card px-2 font-mono text-[13px] outline-none"
                  :placeholder="naming.folder ? 'New folder' : 'New file'"
                  :aria-label="naming.folder ? 'Name of the folder' : 'Name of the file'"
                  @keydown.enter.prevent="endNaming(true)"
                  @keydown.esc.prevent="endNaming(false)"
                  @blur="endNaming(naming.name.trim() !== '')"
                />
                <span v-if="namingProblem" role="alert" class="text-xs text-destructive">{{ namingProblem }}</span>
              </span>
            </div>
            <div
              v-for="entry in rows"
              :key="entry.path"
              role="option"
              :aria-selected="state.selected.includes(entry.path)"
              :data-path="entry.path"
              :data-folder="isFolder(entry) ? '' : undefined"
              :class="
                cn(
                  COLUMNS,
                  'h-8 cursor-default px-4 text-[13px]',
                  state.selected.includes(entry.path) ? 'bg-selected' : 'hover:bg-accent/50',
                  target === entry.path && 'outline outline-2 -outline-offset-2 outline-ring',
                )
              "
              @click="pick(entry, $event)"
              @dblclick="openEntry(entry)"
            >
              <span class="flex min-w-0 items-center gap-2.5">
                <FileIcon :entry="entry" />
                <template v-if="naming?.entry?.path === entry.path">
                  <input
                    ref="nameField"
                    v-model="naming.name"
                    class="h-7 min-w-0 flex-1 border border-ring bg-card px-2 font-mono text-[13px] outline-none"
                    aria-label="New name"
                    @click.stop
                    @dblclick.stop
                    @keydown.enter.prevent="endNaming(true)"
                    @keydown.esc.prevent="endNaming(false)"
                    @blur="endNaming(true)"
                  />
                  <span v-if="namingProblem" role="alert" class="shrink-0 text-xs text-destructive">{{ namingProblem }}</span>
                </template>
                <template v-else>
                  <span :class="cn('truncate font-mono', entry.link && 'max-w-[70%] shrink-0')">{{ entry.name }}</span>
                  <span
                    v-if="entry.link"
                    :class="cn('min-w-0 truncate font-mono text-xs', entry.link.kind === null ? 'text-destructive' : 'text-faint')"
                    :title="entry.link.kind === null ? 'Leads nowhere' : undefined"
                    >→ {{ entry.link.target }}</span
                  >
                </template>
              </span>
              <span class="tnum text-right text-xs text-muted-foreground">
                {{ isFolder(entry) ? "" : humaniseBytes(entry.size) }}
              </span>
              <span class="tnum truncate text-xs text-muted-foreground">{{ dateLabel(entry.modified) }}</span>
              <span class="font-mono text-xs text-muted-foreground">{{ permissions(entry.mode) }}</span>
              <span class="hidden truncate text-xs text-muted-foreground lg:block" :title="`${entry.owner}:${entry.group}`">
                {{ entry.owner === entry.group ? entry.owner : `${entry.owner}:${entry.group}` }}
              </span>
            </div>
            <p v-if="!rows.length && !naming" class="px-4 py-10 text-center text-[13px] text-muted-foreground">
              <template v-if="state.query">
                Nothing here has “{{ state.query }}” in its name.
              </template>
              <template v-else-if="hiddenCount">
                Only hidden files here.
                <button type="button" class="font-medium text-brand underline" @click="showHidden = true">Show them</button>
              </template>
              <template v-else>This folder is empty. Drop files here to upload them.</template>
            </p>
            <p v-if="state.truncated" class="px-4 py-3 text-xs text-muted-foreground">
              This folder has more than these. Use the terminal to see them all.
            </p>
          </div>
        </ContextMenu>
      </AsyncState>
    </template>

    <TransfersPanel :session="session" />

    <div
      v-if="!state.open"
      class="flex h-10 shrink-0 items-center gap-1 border-t bg-card pl-4 pr-2 text-xs text-muted-foreground"
      data-testid="ssh-files-bar"
    >
      <span v-if="landing" class="truncate font-medium text-brand">
        Drop to upload to <span class="font-mono">{{ landing }}</span>
      </span>
      <template v-else-if="chosen.length">
        <span class="tnum mr-auto truncate">
          <span class="font-medium text-foreground">{{ chosen.length === 1 ? chosen[0].name : `${chosen.length} selected` }}</span>
          <template v-if="chosenSize">, {{ humaniseBytes(chosenSize) }}</template>
        </span>
        <Button variant="ghost" size="sm" class="h-7 px-2.5" :disabled="!live" @click="download(state.selected)">
          <Download class="!size-3.5" /> Download
        </Button>
        <Button
          v-if="chosen.length === 1"
          variant="ghost"
          size="sm"
          class="h-7 px-2.5"
          :disabled="!live"
          @click="beginNaming(chosen[0])"
        >
          <Pencil class="!size-3.5" /> Rename
        </Button>
        <Button variant="ghost" size="sm" class="h-7 px-2.5" :disabled="!live" @click="changingMode = true">
          <LockKeyhole class="!size-3.5" /> Permissions
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="h-7 px-2.5 text-destructive hover:text-destructive"
          :disabled="!live"
          @click="deleting = true"
        >
          <Trash2 class="!size-3.5" /> Delete
        </Button>
      </template>
      <template v-else>
        <span class="tnum mr-auto">
          {{ plural(rows.length, "item") }}<template v-if="hiddenCount && !showHidden">, {{ hiddenCount }} hidden</template>
        </span>
        <span v-if="state.space" class="tnum pr-2">{{ humaniseBytes(state.space[0]) }} free of {{ humaniseBytes(state.space[1]) }}</span>
      </template>
    </div>

    <ConflictDialog :session="session" />
    <DeleteFilesDialog
      v-model:open="deleting"
      :session="session"
      :entries="chosen"
      @confirm="transfers.remove(session, state.selected)"
    />
    <PermissionsDialog
      v-model:open="changingMode"
      :entries="chosen"
      :apply="(mode, inside) => files.mode(state.selected, mode, inside)"
    />
  </div>
</template>
