import { markRaw, reactive, ref, type Ref } from "vue";

import type { EditorState } from "@codemirror/state";
import type { IpcError } from "@/ipc/client";

import { allFiles, lookAtFiles, makeFile, readFile, renameFile, trashFile, writeFile, type FileEntry } from "../api";
import { baseName, folderOf, foldersTo, isImage, isIn, moved } from "./paths";

/** A file open in a tab. */
export interface OpenFile {
  path: string;
  state: "loading" | "text" | "image" | "other" | "gone";
  /** Why it is not shown as text. */
  message: string;
  text: string;
  saved: string;
  stamp: string | null;
  /** Something else changed it while it was being changed here. */
  conflict: boolean;
  /** Opened with one click: the next one takes its tab. */
  passing: boolean;
  /** Where to go once it is shown. */
  goTo: { line: number; column?: number; length?: number } | null;
  /** Counts the times the text was put there by something else. */
  turn: number;
}

export interface Code {
  readonly site: string;
  tabs: OpenFile[];
  active: string | null;
  folders: Record<string, FileEntry[] | undefined>;
  expanded: string[];
  /** The files opened last, newest first. */
  recent: string[];
  paths: string[];
  error: string;
  /** The tabs closed last, newest last. */
  closed: string[];
}

const EVERY_MS = 2000;
/** A draft longer than this is not kept over a restart. */
const DRAFT = 200_000;

const keyOf = (site: string): string => `cipi.code.${site}`;
export const isDirty = (file: OpenFile): boolean => file.state === "text" && file.text !== file.saved;

interface Kept {
  tabs: { path: string; draft?: string; stamp?: string | null }[];
  active: string | null;
  expanded: string[];
  recent: string[];
}

function readKept(site: string): Kept {
  const none: Kept = { tabs: [], active: null, expanded: [], recent: [] };
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(site)) ?? "null") as Partial<Kept> | null;
    return kept && Array.isArray(kept.tabs) ? { ...none, ...kept } : none;
  } catch {
    return none;
  }
}

const blank = (path: string, passing: boolean): OpenFile => ({
  path, state: "loading", message: "", text: "", saved: "", stamp: null, conflict: false, passing, goTo: null, turn: 0,
});

/** The editor of one site. It outlives its page, so that what is open and not
 *  saved is still there when the user comes back. */
export function createCode(site: string) {
  const code = reactive<Code>({ site, tabs: [], active: null, folders: {}, expanded: [], recent: [], paths: [], error: "", closed: [] });
  const ready: Ref<boolean> = ref(false);
  /** What the editors held when they were last on screen, to undo further back. */
  const states = new Map<string, EditorState>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watching = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const find = (path: string | null): OpenFile | undefined => code.tabs.find((t) => t.path === path);

  function keepNow(): void {
    const kept: Kept = {
      tabs: code.tabs
        .filter((t) => !t.passing || isDirty(t))
        .map((t) => (isDirty(t) && t.text.length < DRAFT ? { path: t.path, draft: t.text, stamp: t.stamp } : { path: t.path })),
      active: code.active,
      expanded: code.expanded,
      recent: code.recent.slice(0, 30),
    };
    try {
      localStorage.setItem(keyOf(site), JSON.stringify(kept));
    } catch {
      // Full: what is open is a convenience.
    }
  }
  function keep(): void {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(keepNow, 400);
  }

  async function load(file: OpenFile, draft?: { text: string; stamp: string | null }): Promise<void> {
    if (isImage(file.path) && !file.path.endsWith(".svg")) {
      file.state = "image";
      file.turn += 1;
      return;
    }
    try {
      const { text, stamp } = await readFile(site, file.path);
      file.saved = text;
      file.text = draft?.text ?? text;
      file.conflict = draft !== undefined && draft.stamp !== stamp && draft.text !== text;
      file.stamp = stamp;
      file.state = "text";
      // The editor puts the difference in place, so that undoing goes further back.
      file.turn += 1;
    } catch (e) {
      const { code: why, message } = e as IpcError;
      file.state = why === "not_found" ? "gone" : "other";
      file.message = message;
    }
  }

  async function open(path: string, options: { passing?: boolean; line?: number; column?: number; length?: number } = {}): Promise<void> {
    let file = find(path);
    if (!file) {
      const next = reactive(blank(path, options.passing ?? false)) as OpenFile;
      const taken = options.passing ? code.tabs.findIndex((t) => t.passing && !isDirty(t)) : -1;
      if (taken >= 0) code.tabs.splice(taken, 1, next);
      else code.tabs.splice(code.tabs.findIndex((t) => t.path === code.active) + 1 || code.tabs.length, 0, next);
      file = next;
    } else if (!options.passing) file.passing = false;
    code.active = path;
    code.recent = [path, ...code.recent.filter((p) => p !== path)].slice(0, 30);
    if (options.line) file.goTo = { line: options.line, column: options.column, length: options.length };
    keep();
    if (file.state === "loading" || file.state === "gone") await load(file);
  }

  function close(path: string): void {
    const at = code.tabs.findIndex((t) => t.path === path);
    if (at < 0) return;
    code.tabs.splice(at, 1);
    states.delete(path);
    code.closed = [...code.closed.filter((p) => p !== path), path].slice(-20);
    if (code.active === path) code.active = (code.tabs[at] ?? code.tabs[at - 1])?.path ?? null;
    keep();
  }

  function change(path: string, text: string): void {
    const file = find(path);
    if (!file || file.text === text) return;
    file.text = text;
    file.passing = false;
    keep();
  }

  /** Opens again the tab closed last. */
  async function reopen(): Promise<void> {
    const path = code.closed.pop();
    if (path) await open(path);
  }
  function step(by: 1 | -1): void {
    const at = code.tabs.findIndex((t) => t.path === code.active);
    const next = code.tabs[(at + by + code.tabs.length) % code.tabs.length];
    if (next) code.active = next.path;
    keep();
  }

  /** Puts another text in an open file, as if it was written there. */
  function put(path: string, text: string): void {
    const file = find(path);
    if (!file || file.state !== "text") return;
    file.text = text;
    file.passing = false;
    file.turn += 1;
    keep();
  }
  /** Follows the files that got another name. */
  function followMoves(moves: readonly { from: string; to: string }[]): void {
    for (const { from, to } of moves) {
      const state = states.get(from);
      if (state) states.set(to, state), states.delete(from);
      for (const file of code.tabs) file.path = moved(file.path, from, to);
      if (code.active) code.active = moved(code.active, from, to);
      code.recent = code.recent.map((f) => moved(f, from, to));
    }
    keep();
  }

  /** Saves a file. `anyway` writes over what something else put there. */
  async function save(path: string, anyway = false): Promise<void> {
    const file = find(path);
    if (!file || file.state !== "text" || (!isDirty(file) && !anyway)) return;
    const text = file.text;
    try {
      file.stamp = await writeFile(site, path, text, anyway ? null : file.stamp);
      file.saved = text;
      file.conflict = false;
      keep();
    } catch (e) {
      if ((e as IpcError).code === "changed") file.conflict = true;
      throw e;
    }
  }

  /** Takes what is on the disk, whatever was written here. */
  async function reload(path: string): Promise<void> {
    const file = find(path);
    if (file) await load(file);
    keep();
  }

  async function look(): Promise<void> {
    const folders = ["", ...code.expanded];
    const files = code.tabs.map((t) => t.path);
    try {
      const seen = await lookAtFiles(site, folders, files);
      code.error = "";
      for (const folder of folders) {
        const entries = seen.folders[folder];
        if (entries) {
          // The same list again would draw the whole tree again.
          if (JSON.stringify(entries) !== JSON.stringify(code.folders[folder])) code.folders[folder] = entries;
        } else if (folder) {
          code.expanded = code.expanded.filter((f) => !isIn(f, folder));
          delete code.folders[folder];
        }
      }
      for (const file of [...code.tabs]) {
        const stamp = seen.files[file.path];
        if (file.state === "image") {
          if (file.stamp && stamp && stamp !== file.stamp) file.turn += 1;
          file.stamp = stamp ?? null;
        } else if (file.state === "text" && stamp === null) {
          if (isDirty(file)) file.stamp = null;
          else Object.assign(file, { state: "gone", message: `${baseName(file.path)} is not there any more.` });
        } else if (file.state === "gone" && stamp) await load(file);
        else if (file.state === "text" && stamp && stamp !== file.stamp) {
          if (!isDirty(file)) await load(file);
          else file.conflict = true;
        }
      }
    } catch (e) {
      code.error = (e as IpcError).message;
    }
    ready.value = true;
  }

  function again(): void {
    clearTimeout(timer);
    if (!watching) return;
    timer = setTimeout(async () => {
      if (!document.hidden) await look();
      again();
    }, EVERY_MS);
  }

  /** Follows the disk while a page shows the editor. */
  function follow(): () => void {
    watching += 1;
    void look().then(again);
    return () => {
      watching -= 1;
      if (!watching) clearTimeout(timer);
      keepNow();
    };
  }

  async function toggle(folder: string, shown = !code.expanded.includes(folder)): Promise<void> {
    code.expanded = shown ? [...new Set([...code.expanded, folder])] : code.expanded.filter((f) => f !== folder);
    keep();
    if (shown && !code.folders[folder]) await look();
  }
  /** Opens every folder down to a file. */
  async function reveal(path: string): Promise<void> {
    const above = foldersTo(path).filter((f) => !code.expanded.includes(f));
    if (!above.length) return;
    code.expanded = [...code.expanded, ...above];
    keep();
    await look();
  }
  const collapse = (): void => {
    code.expanded = [];
    keep();
  };

  async function readPaths(): Promise<void> {
    code.paths = markRaw((await allFiles(site)).paths);
  }

  async function make(path: string, folder: boolean): Promise<void> {
    await makeFile(site, path, folder);
    await reveal(path);
    await look();
    if (!folder) await open(path);
  }
  async function rename(from: string, to: string): Promise<void> {
    if (from === to) return;
    await renameFile(site, from, to);
    code.expanded = code.expanded.map((f) => moved(f, from, to));
    followMoves([{ from, to }]);
    await look();
  }
  async function trash(path: string): Promise<void> {
    await trashFile(site, path);
    for (const file of [...code.tabs]) if (isIn(file.path, path)) close(file.path);
    await look();
  }

  const kept = readKept(site);
  code.expanded = kept.expanded;
  code.recent = kept.recent;
  for (const { path, draft, stamp } of kept.tabs) {
    const file = reactive(blank(path, false)) as OpenFile;
    code.tabs.push(file);
    void load(file, draft === undefined ? undefined : { text: draft, stamp: stamp ?? null });
  }
  code.active = code.tabs.some((t) => t.path === kept.active) ? kept.active : (code.tabs[0]?.path ?? null);

  return {
    code, ready, states, find, open, close, change, save, reload, look, follow, toggle, reveal, collapse, readPaths, make, rename, trash, keepNow, reopen, step, put, followMoves,
    folderOfActive: (): string => (code.active ? folderOf(code.active) : ""),
  };
}
export type CodeStore = ReturnType<typeof createCode>;

const stores = new Map<string, CodeStore>();
export function useCode(site: string): CodeStore {
  let store = stores.get(site);
  if (!store) stores.set(site, (store = createCode(site)));
  return store;
}
/** Whether a site has something open that was not saved. */
export const hasUnsaved = (site: string): boolean => stores.get(site)?.code.tabs.some(isDirty) ?? false;
