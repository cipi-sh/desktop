/** The typed client of `src-tauri/src/areas/docs.rs`. Pages are read and
 *  written as any file of a site is. */
import type { Piece } from "@/areas/brief/api";
import { call } from "@/ipc/client";

export const FOLDER = ".docs";
/** Pictures and files of the pages. */
export const FILES = "files";

export interface Docs {
  site: string;
  there: boolean;
  /** From `.docs`. */
  pages: Piece[];
  /** The order that was chosen in a folder, as names without ending. */
  orders: Record<string, string[]>;
  flow: "larapilot" | "partitura" | null;
  flow_told: boolean;
}
export interface Commit {
  hash: string;
  when: number;
  who: string;
  subject: string;
  path: string;
}
export interface Newer {
  path: string;
  when: number;
  gone: boolean;
}
export interface InGit {
  ignored: boolean;
  branch: string;
  /** From the root of the project. */
  changed: { path: string; what: "new" | "changed" | "removed" }[];
  /** By the path of the page from `.docs`. */
  last: Record<string, Commit>;
  /** Code that changed after the page that talks about it. */
  behind: Record<string, Newer[]>;
}

export const readDocs = (sites: string[]): Promise<Docs[]> => call("docs_read", { sites });
/** What the project says of itself elsewhere, with paths from its root. */
export const besideDocs = (site: string): Promise<Piece[]> => call("docs_beside", { site });
export const docsInGit = (sites: string[]): Promise<Record<string, InGit>> => call("docs_git", { sites });
export const historyOf = (site: string, page: string): Promise<Commit[]> => call("docs_history", { site, page });
export const versionOf = (site: string, { hash, path }: Commit): Promise<string> => call("docs_version", { site, hash, path });
export const commitDocs = (site: string, message: string, paths: string[]): Promise<void> => call("docs_commit", { site, message, paths });
/** Copies files of this computer beside the pages. Returns where each went. */
export const takeFiles = (site: string, paths: string[]): Promise<string[]> => call("docs_take", { site, paths });
