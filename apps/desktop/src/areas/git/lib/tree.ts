/** Files as a tree of folders, with folders that hold one folder drawn as one. */
export interface Folder<T> {
  /** Its path, which names it when it is folded. */
  path: string;
  /** What is shown: `app/Http/Controllers` when nothing else is on the way. */
  name: string;
  folders: Folder<T>[];
  files: { name: string; file: T }[];
}

/** One line of the drawn tree. */
export type TreeRow<T> =
  | { kind: "folder"; depth: number; path: string; name: string; files: T[]; open: boolean }
  | { kind: "file"; depth: number; name: string; file: T };

export function buildTree<T extends { path: string }>(files: readonly T[]): Folder<T> {
  const root: Folder<T> = { path: "", name: "", folders: [], files: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    const name = parts.pop() ?? file.path;
    let folder = root;
    for (const part of parts) {
      let next = folder.folders.find((f) => f.name === part);
      if (!next) {
        next = { path: folder.path ? `${folder.path}/${part}` : part, name: part, folders: [], files: [] };
        folder.folders.push(next);
      }
      folder = next;
    }
    folder.files.push({ name, file });
  }
  root.folders.forEach(compact);
  return root;
}

function compact<T>(folder: Folder<T>): void {
  while (folder.folders.length === 1 && folder.files.length === 0) {
    const [only] = folder.folders;
    folder.name = `${folder.name}/${only.name}`;
    folder.path = only.path;
    folder.files = only.files;
    folder.folders = only.folders;
  }
  folder.folders.forEach(compact);
}

/** Every file at or below a folder. */
export function filesIn<T>(folder: Folder<T>): T[] {
  return [...folder.folders.flatMap(filesIn), ...folder.files.map((f) => f.file)];
}

/** The lines to draw, folders first, without what is in a folded one. */
export function treeRows<T>(folder: Folder<T>, folded: ReadonlySet<string>, depth = 0): TreeRow<T>[] {
  const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);
  return [
    ...[...folder.folders].sort(byName).flatMap((child): TreeRow<T>[] => {
      const open = !folded.has(child.path);
      const row = { kind: "folder" as const, depth, path: child.path, name: child.name, files: filesIn(child), open };
      return open ? [row, ...treeRows(child, folded, depth + 1)] : [row];
    }),
    ...[...folder.files].sort(byName).map((f) => ({ kind: "file" as const, depth, name: f.name, file: f.file })),
  ];
}
