import { reactive } from "vue";

import type { IpcError } from "@/ipc/client";

import {
  sshFilesCreate,
  sshFilesList,
  sshFilesMode,
  sshFilesRead,
  sshFilesRename,
  sshFilesWrite,
  type FileEntry,
  type TextRead,
} from "./api";
import { joinPath, parentOf, shownEntries, type Sort } from "./lib";
import type { Session } from "./sessions";
import { showHidden } from "./settings";

/** A file open for reading or editing. */
export interface OpenFile {
  path: string;
  name: string;
  loading: boolean;
  /** Why it is not shown. */
  problem: string;
  /** As it is on the server. */
  saved: string;
  text: string;
  version: string;
  crlf: boolean;
  /** Lines end in both ways: saving makes them all alike. */
  mixed: boolean;
  saving: boolean;
  /** Somebody else saved it meanwhile. */
  conflict: boolean;
}

export interface FilesState {
  /** Empty until the first folder is read. */
  path: string;
  home: string;
  entries: FileEntry[];
  truncated: boolean;
  space: [number, number] | null;
  loading: boolean;
  /** Why the folder could not be read; the last one stays on screen. */
  error: string;
  /** Paths. */
  selected: string[];
  sort: Sort;
  query: string;
  past: string[];
  future: string[];
  open: OpenFile | null;
}

export interface FilesStore {
  readonly state: FilesState;
  shown: () => FileEntry[];
  /** Null is where the connection starts. Resolves to whether it could be read. */
  go: (path: string | null, remember?: boolean) => Promise<boolean>;
  back: () => void;
  forward: () => void;
  up: () => void;
  refresh: () => Promise<void>;
  create: (name: string, folder: boolean) => Promise<void>;
  rename: (entry: FileEntry, name: string) => Promise<void>;
  mode: (paths: string[], mode: number, inside: boolean) => Promise<void>;
  /** Opens a text file. */
  read: (entry: Pick<FileEntry, "path" | "name">) => Promise<void>;
  /** Saves the open file. `anyway` writes over what somebody else saved. */
  save: (anyway?: boolean) => Promise<boolean>;
  closeFile: () => void;
  dispose: () => void;
}

function unreadable(read: Exclude<TextRead, { kind: "text" }>): string {
  return read.kind === "binary"
    ? "This is not a text file. Download it to open it."
    : "This file is too large to open here. Download it instead.";
}

/** The files of a session: one folder at a time, with a way back. */
export function createFiles(session: Session): FilesStore {
  const state = reactive<FilesState>({
    path: "",
    home: "",
    entries: [],
    truncated: false,
    space: null,
    loading: false,
    error: "",
    selected: [],
    sort: { key: "name", descending: false },
    query: "",
    past: [],
    future: [],
    open: null,
  });
  let latest = 0;

  async function go(path: string | null, remember = true): Promise<boolean> {
    if (!session.id) return false;
    const mine = ++latest;
    state.loading = true;
    try {
      const folder = await sshFilesList(session.id, path);
      if (mine !== latest) return false;
      const moved = folder.path !== state.path;
      if (moved && remember && state.path) {
        state.past.push(state.path);
        state.future = [];
      }
      if (moved) {
        state.query = "";
        state.selected = [];
      } else {
        const there = new Set(folder.entries.map((e) => e.path));
        state.selected = state.selected.filter((p) => there.has(p));
      }
      Object.assign(state, folder, { error: "" });
      return true;
    } catch (e) {
      if (mine === latest) state.error = (e as IpcError).message;
      return false;
    } finally {
      if (mine === latest) state.loading = false;
    }
  }

  async function step(from: string[], to: string[]): Promise<void> {
    const path = from[from.length - 1];
    if (!path) return;
    const here = state.path;
    if (!(await go(path, false))) return;
    from.pop();
    to.push(here);
  }

  const refresh = async (): Promise<void> => void (await go(state.path || null, false));

  async function changed(work: (id: string) => Promise<unknown>): Promise<void> {
    if (!session.id) return;
    try {
      await work(session.id);
    } finally {
      await refresh();
    }
  }

  async function read(entry: Pick<FileEntry, "path" | "name">): Promise<void> {
    if (!session.id) return;
    state.open = {
      path: entry.path,
      name: entry.name,
      loading: true,
      problem: "",
      saved: "",
      text: "",
      version: "",
      crlf: false,
      mixed: false,
      saving: false,
      conflict: false,
    };
    const open = state.open;
    try {
      const file = await sshFilesRead(session.id, entry.path);
      if (file.kind === "text") {
        const text = file.text.replace(/\r\n/g, "\n");
        Object.assign(open, {
          path: file.path,
          saved: text,
          text,
          version: file.version,
          crlf: file.line_ends === "crlf",
          mixed: file.line_ends === "mixed",
        });
      } else open.problem = unreadable(file);
    } catch (e) {
      open.problem = (e as IpcError).message;
    } finally {
      open.loading = false;
    }
  }

  async function save(anyway = false): Promise<boolean> {
    const open = state.open;
    if (!open || !session.id || open.saving) return false;
    const text = open.text;
    open.saving = true;
    try {
      open.version = await sshFilesWrite(session.id, open.path, text, open.crlf, anyway ? null : open.version);
      Object.assign(open, { saved: text, conflict: false, mixed: false });
      void refresh();
      return true;
    } catch (e) {
      if ((e as IpcError).code !== "changed") throw e;
      open.conflict = true;
      return false;
    } finally {
      open.saving = false;
    }
  }

  return {
    state,
    shown: () => shownEntries(state.entries, { sort: state.sort, hidden: showHidden.value, query: state.query }),
    go,
    back: () => void step(state.past, state.future),
    forward: () => void step(state.future, state.past),
    up: () => void go(parentOf(state.path)),
    refresh,
    create: (name, folder) => changed((id) => sshFilesCreate(id, joinPath(state.path, name), folder)),
    rename: (entry, name) =>
      changed((id) => sshFilesRename(id, entry.path, joinPath(parentOf(entry.path), name))),
    mode: (paths, mode, inside) => changed((id) => sshFilesMode(id, paths, mode, inside)),
    read,
    save,
    closeFile: () => (state.open = null),
    dispose: () => {
      latest++;
      state.open = null;
    },
  };
}
