/** The typed client of `src-tauri/src/areas/briefs.rs`. The files of a brief
 *  are read and written as any file of a site is. */
import { call } from "@/ipc/client";

export const FOLDER = ".brief";

export interface Piece {
  /** From `.brief`. */
  path: string;
  size: number;
  changed: number;
  /** For Markdown. */
  text: string | null;
}
export interface Flow {
  kind: "larapilot" | "partitura";
  backlog: string | null;
  prd: boolean;
  told: boolean;
}
export interface Brief {
  site: string;
  there: boolean;
  pieces: Piece[];
  flow: Flow | null;
}
export interface Loose {
  /** `brief:<name>`, which stands for a site wherever one is asked for. */
  site: string;
  root: string;
}
export type Kept = "nowhere" | "shared" | "private";

export const readBriefs = (sites: string[]): Promise<Brief[]> => call("briefs_read", { sites });
export const looseBriefs = (): Promise<Loose[]> => call("briefs_loose");
export const newBrief = (title: string): Promise<Loose> => call("brief_new", { title });
export const giveBrief = (from: string, to: string): Promise<void> => call("brief_give", { from, to });
export const trashBrief = (site: string): Promise<void> => call("brief_trash", { site });
/** Copies files of this computer into the documents. Returns where each went. */
export const takeFiles = (site: string, paths: string[]): Promise<string[]> => call("brief_take", { site, paths });
export const briefInGit = (site: string): Promise<Kept> => call("brief_git", { site });
export const keepBriefPrivate = (site: string, priv: boolean): Promise<Kept> => call("brief_git_set", { site, private: priv });
