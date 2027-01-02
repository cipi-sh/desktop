/**
 * The typed client of a site's own pages: its files, terminals on this
 * computer, and how its files were before an assistant worked on them
 * (`src-tauri/src/areas/site_*.rs`, `local_shell.rs`).
 */
import { Channel, invoke } from "@tauri-apps/api/core";

import { call, IpcError } from "@/ipc/client";

export interface FileEntry {
  name: string;
  /** From the folder of the site. */
  path: string;
  kind: "folder" | "file";
  size: number;
}
export interface FileText {
  text: string;
  /** Which version this is: given back when saving. */
  stamp: string;
}
export interface Look {
  folders: Record<string, FileEntry[] | null>;
  files: Record<string, string | null>;
}
export interface SearchQuery {
  text: string;
  regex?: boolean;
  case?: boolean;
  word?: boolean;
  only?: string[];
  everything?: boolean;
}
export interface SearchHit {
  line: number;
  column: number;
  length: number;
  text: string;
  at: number;
}
export interface SearchFile {
  path: string;
  hits: SearchHit[];
}
export interface SearchResult {
  files: SearchFile[];
  hits: number;
  more: boolean;
}

export const lookAtFiles = (site: string, folders: string[], files: string[]): Promise<Look> =>
  call("site_files_look", { site, folders, files });
export const allFiles = (site: string): Promise<{ paths: string[]; more: boolean }> => call("site_files_all", { site });
export const readFile = (site: string, path: string): Promise<FileText> => call("site_file_read", { site, path });
export const readBytes = async (site: string, path: string): Promise<Uint8Array> =>
  new Uint8Array(await call<ArrayBuffer>("site_file_bytes", { site, path }));
/** Without a stamp it takes the place of whatever is there. */
export const writeFile = (site: string, path: string, text: string, stamp: string | null): Promise<string> =>
  call("site_file_write", { site, path, text, stamp });
export const makeFile = (site: string, path: string, folder = false): Promise<void> =>
  call("site_file_make", { site, path, folder });
export const renameFile = (site: string, from: string, to: string): Promise<void> =>
  call("site_file_rename", { site, from, to });
export const trashFile = (site: string, path: string): Promise<void> => call("site_file_trash", { site, path });
export const searchFiles = (site: string, query: SearchQuery): Promise<SearchResult> =>
  call("site_files_search", { site, query });
export const replaceInFiles = (site: string, query: SearchQuery, replacement: string, files: string[]): Promise<number> =>
  call("site_files_replace", { site, query, with: replacement, files });
export const checkPhp = (site: string, path: string): Promise<{ line: number; message: string } | null> =>
  call("site_php_check", { site, path });
export interface Formatted {
  tool: string;
  /** The text, laid out. Null when it is not code that can be read. */
  text: string | null;
  mistake: { line: number; message: string } | null;
}
/** Lays out a text as the file `path`. Nothing is written. */
export const formatFile = (site: string, path: string, text: string, how: Record<string, unknown>): Promise<Formatted> =>
  call("site_file_format", { site, path, text, how });
/** Something that lays out code, and where it is. */
export interface Formatter {
  id: string;
  name: string;
  languages: string[];
  place: "project" | "computer" | null;
  /** The file of the project with what it wants. */
  config: string | null;
  install: string;
}
export const formattersOf = (site: string | null): Promise<Formatter[]> => call("site_formatters", { site });

/** Sends bytes as they are, with what they are in a header. */
export async function sendBytes<T>(command: string, what: Record<string, unknown>, bytes: Uint8Array): Promise<T> {
  try {
    return await invoke<T>(command, bytes, { headers: { put: encodeURIComponent(JSON.stringify(what)) } });
  } catch (e) {
    const { code, message } = (e ?? {}) as { code?: string; message?: string };
    throw new IpcError(message ?? String(e), code);
  }
}
export const putBytes = (site: string, path: string, bytes: Uint8Array, replace = false): Promise<string> =>
  sendBytes("site_file_put", { site, path, replace }, bytes);

// ── terminals ──
export interface ShellAsk {
  /** Without one, the home folder of the user. */
  site?: string;
  folder?: string;
  /** Typed once the shell is ready. */
  run?: string;
  env?: Record<string, string>;
}
export type LocalShellEnd = { event: "exit"; status: number | null; signal: string | null };

export async function openShell(
  ask: ShellAsk,
  size: { columns: number; rows: number },
  onOutput: (bytes: Uint8Array) => void,
  onEnd: (end: LocalShellEnd) => void,
): Promise<string> {
  const output = new Channel<ArrayBuffer | LocalShellEnd>();
  output.onmessage = (message) => {
    if ("event" in message) onEnd(message);
    else onOutput(new Uint8Array(message));
  };
  return call("local_shell_open", { ask: { ...ask, ...size }, output });
}
export const writeShell = (shell: string, text: string): Promise<void> => call("local_shell_write", { shell, text });
export const resizeShell = (shell: string, columns: number, rows: number): Promise<void> =>
  call("local_shell_resize", { shell, columns, rows });
export const ackShell = (shell: string, bytes: number): Promise<void> => call("local_shell_ack", { shell, bytes });
export const closeShell = (shell: string): Promise<void> => call("local_shell_close", { shell });

// ── one command, until it ends ──
/** Runs a program in the folder of the site and returns its exit status. */
export function runIn(site: string, run: string, command: string[], onLine: (line: string) => void): Promise<number> {
  const output = new Channel<string>();
  output.onmessage = onLine;
  return call("site_run", { site, run, command, output });
}
export const stopRun = (run: string): Promise<void> => call("site_run_stop", { run });

// ── how the files were ──
export interface KeptChange {
  path: string;
  what: "added" | "changed" | "removed";
  added: number;
  removed: number;
  binary: boolean;
}
export const keepFiles = (site: string, among?: string[]): Promise<string> => call("site_keep", { site, among: among ?? null });
export const keptChanges = (site: string, moment: string): Promise<KeptChange[]> =>
  call("site_keep_changes", { site, moment });
export const keptFile = (site: string, moment: string, path: string): Promise<{ before: string | null; after: string | null }> =>
  call("site_keep_file", { site, moment, path });
export const restoreKept = (site: string, moment: string, paths: string[]): Promise<void> =>
  call("site_keep_restore", { site, moment, paths });
