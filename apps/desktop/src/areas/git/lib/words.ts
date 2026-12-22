/** How the Git area says things: one wording for each, used on every screen. */
import type { Branch, Change, ConflictKind, Operation, OperationKind, Summary } from "../api";

/** The letter and the colour of a change, as Git clients write them. */
export const CHANGES: Record<Change, { letter: string; word: string; tone: string }> = {
  added: { letter: "A", word: "New", tone: "text-success" },
  untracked: { letter: "U", word: "New", tone: "text-success" },
  modified: { letter: "M", word: "Changed", tone: "text-warning" },
  type_changed: { letter: "T", word: "Changed type", tone: "text-warning" },
  deleted: { letter: "D", word: "Deleted", tone: "text-destructive" },
  renamed: { letter: "R", word: "Renamed", tone: "text-info" },
  copied: { letter: "C", word: "Copied", tone: "text-info" },
};

export function many(count: number, one: string, more = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;
}

export const short = (hash: string): string => hash.slice(0, 7);

/** The last part of a path, and the folder before it. */
export function splitPath(path: string): { name: string; folder: string } {
  const at = path.lastIndexOf("/");
  return { name: path.slice(at + 1), folder: at < 0 ? "" : path.slice(0, at) };
}

/** `/Users/dev/Sites/shop` as `~/Sites/shop`. */
export function tidyPath(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~");
}

export interface State {
  tone: "ok" | "attention" | "bad" | "idle";
  text: string;
}

export const OPERATIONS: Record<OperationKind, string> = {
  merge: "Merging",
  rebase: "Rebasing",
  cherry_pick: "Copying a commit",
  revert: "Undoing a commit",
  patches: "Applying patches",
};

/** Where a repository stands, most pressing first. */
export function statesOf(summary: Summary): State[] {
  const states: State[] = [];
  if (summary.conflicts) states.push({ tone: "bad", text: many(summary.conflicts, "conflict") });
  if (summary.operation) states.push({ tone: "attention", text: OPERATIONS[summary.operation] });
  if (summary.changes) {
    const count = summary.more ? "Many changes" : many(summary.changes, "changed file");
    states.push({ tone: "attention", text: count });
  }
  if (summary.ahead) states.push({ tone: "attention", text: `${summary.ahead} to push` });
  if (summary.unpublished) states.push({ tone: "attention", text: `${summary.unpublished} not on the remote` });
  if (summary.behind) states.push({ tone: "idle", text: `${summary.behind} to pull` });
  if (!states.length) states.push({ tone: summary.head ? "ok" : "idle", text: summary.head ? "Clean" : "No commits yet" });
  return states;
}

/** Whether something here waits for the user. */
export function needsAttention(summary: Summary): boolean {
  return Boolean(summary.conflicts || summary.operation || summary.changes || summary.ahead || summary.unpublished);
}

export const hasUnpushed = (summary: Summary): boolean => summary.ahead > 0 || summary.unpublished > 0;

/** What a conflict is about, in terms of the two sides' names. */
export function conflictText(kind: ConflictKind, ours: string, theirs: string): string {
  switch (kind) {
    case "both_modified":
      return `${ours} and ${theirs} changed the same lines.`;
    case "both_added":
      return `${ours} and ${theirs} both added this file, with different contents.`;
    case "both_deleted":
      return "Both sides moved or deleted this file.";
    case "added_by_us":
      return `${ours} added this file under this name.`;
    case "added_by_them":
      return `${theirs} added this file under this name.`;
    case "deleted_by_us":
      return `${ours} deleted this file and ${theirs} changed it.`;
    case "deleted_by_them":
      return `${theirs} deleted this file and ${ours} changed it.`;
  }
}

/** Which sides of a conflict have the file at all. */
export function sidesOf(kind: ConflictKind): { ours: boolean; theirs: boolean } {
  return {
    ours: !["deleted_by_us", "added_by_them", "both_deleted"].includes(kind),
    theirs: !["deleted_by_them", "added_by_us", "both_deleted"].includes(kind),
  };
}

/** What the two sides are called. In a rebase git calls the branch being
 *  followed "ours", so names say it and the words of git do not. */
export function sideNames(operation: Operation | null): { ours: string; theirs: string } {
  if (!operation) return { ours: "What is here", theirs: "The stash" };
  const branch = operation.branch ?? "This branch";
  const other = operation.other ?? "the other side";
  switch (operation.kind) {
    case "rebase":
      return { ours: other, theirs: `Your commit on ${branch}` };
    case "merge":
      return { ours: branch, theirs: other };
    case "cherry_pick":
      return { ours: branch, theirs: `Commit ${other}` };
    case "revert":
      return { ours: branch, theirs: `Before ${other}` };
    case "patches":
      return { ours: branch, theirs: "The patch" };
  }
}

/** Branches whose work is safe elsewhere, so that deleting them loses nothing. */
export function finishedBranches(branches: readonly Branch[], keep: readonly (string | null)[]): Branch[] {
  const kept = new Set([...keep, "main", "master", "production", "prod"]);
  return branches.filter(
    (b) => !b.remote && !b.current && !b.elsewhere && !kept.has(b.name) && b.merged && b.ahead === 0,
  );
}

/** The percentage in a line of git's progress, or null. */
export function percentIn(line: string): number | null {
  const found = /(\d{1,3})%/.exec(line);
  return found ? Math.min(100, Number(found[1])) : null;
}
