import type { Change } from "@/areas/git/api";

import type { FileEntry } from "../api";
import { folderOf } from "./paths";

export interface TreeRow extends FileEntry {
  depth: number;
  open: boolean;
  change: Change | null;
  /** Something in this folder changed. */
  touched: boolean;
}

/** The rows a tree shows, top to bottom. */
export function treeRows(
  folders: Record<string, FileEntry[] | undefined>,
  expanded: readonly string[],
  letters: ReadonlyMap<string, Change>,
): TreeRow[] {
  const open = new Set(expanded);
  const touched = new Set<string>();
  for (const path of letters.keys()) {
    for (let folder = folderOf(path); folder && !touched.has(folder); folder = folderOf(folder)) touched.add(folder);
  }
  const rows: TreeRow[] = [];
  const add = (folder: string, depth: number): void => {
    for (const entry of folders[folder] ?? []) {
      const isOpen = entry.kind === "folder" && open.has(entry.path);
      rows.push({
        ...entry,
        depth,
        open: isOpen,
        change: letters.get(entry.path) ?? null,
        touched: entry.kind === "folder" && touched.has(entry.path),
      });
      if (isOpen) add(entry.path, depth + 1);
    }
  };
  add("", 0);
  return rows;
}
