/**
 * The typed client of the Git area: `src-tauri/src/areas/git.rs`, and the wire
 * types of `crates/cipi-git`. A repository is named by the id the list gave it.
 */
import { call } from "@/ipc/client";

export type Change = "added" | "modified" | "deleted" | "renamed" | "copied" | "type_changed" | "untracked";

export type ConflictKind =
  | "both_modified"
  | "both_added"
  | "both_deleted"
  | "added_by_us"
  | "added_by_them"
  | "deleted_by_us"
  | "deleted_by_them";

export type OperationKind = "merge" | "rebase" | "cherry_pick" | "revert" | "patches";

/** A repository of the list. */
export interface Repository {
  id: string;
  name: string;
  root: string;
  /** The local sites served from it. */
  sites: string[];
  /** The user added it by hand. */
  added: boolean;
  /** Its folder is gone, or is no repository any more. */
  missing: boolean;
}

export interface Remote {
  name: string;
  url: string;
  /** `github.com/org/shop`: the same for every form of the address. */
  normalized: string;
}

export interface RefName {
  kind: "branch" | "remote" | "tag";
  name: string;
  current: boolean;
}

export interface Commit {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  date: number;
  refs: RefName[];
  subject: string;
  body: string;
  committer: string | null;
}

export interface CommitFile {
  path: string;
  from: string | null;
  change: Change;
  added: number;
  removed: number;
  binary: boolean;
}

export interface CommitDetail {
  commit: Commit;
  files: CommitFile[];
  pushed: boolean;
}

/** What the list says about a repository. */
export interface Summary {
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  changes: number;
  more: boolean;
  conflicts: number;
  operation: OperationKind | null;
  /** Commits on no remote, on a branch that follows none. */
  unpublished: number;
  last: Commit | null;
  remotes: Remote[];
}

/** A changed file of the work tree. */
export interface WorkFile {
  path: string;
  from: string | null;
  staged: Change | null;
  unstaged: Change | null;
  conflict: ConflictKind | null;
  submodule: boolean;
}

export interface Status {
  branch: string | null;
  head: string | null;
  upstream: string | null;
  upstream_gone: boolean;
  ahead: number;
  behind: number;
  stashes: number;
  files: WorkFile[];
  more: boolean;
}

export interface Operation {
  kind: OperationKind;
  branch: string | null;
  other: string | null;
  step: [number, number] | null;
  message: string | null;
}

export interface Snapshot {
  status: Status;
  operation: Operation | null;
  remotes: Remote[];
  last: Commit | null;
  /** The last commit is on a remote, so it does not change any more. */
  pushed: boolean;
  default_branch: string | null;
  identity: { name: string; email: string } | null;
}

export interface Branch {
  name: string;
  /** The remote it is on, for one that is not here. */
  remote: string | null;
  head: string;
  upstream: string | null;
  gone: boolean;
  ahead: number;
  behind: number;
  date: number;
  author: string;
  subject: string;
  current: boolean;
  elsewhere: string | null;
  merged: boolean;
}

export type LineKind = "context" | "added" | "removed";

export interface DiffLine {
  kind: LineKind;
  text: string;
  unended?: boolean;
}

export interface Hunk {
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  heading: string;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  from: string | null;
  change: Change;
  mode: [string, string] | null;
  binary: boolean;
  added: number;
  removed: number;
  hunks: Hunk[];
  cut: boolean;
  digest: string;
}

export type DiffTarget =
  | { of: "unstaged" }
  | { of: "staged" }
  | { of: "commit"; hash: string }
  | { of: "stash"; hash: string }
  | { of: "range"; from: string; to: string };

export interface DiffOptions {
  paths?: string[];
  context?: number | null;
  ignore_space?: boolean;
}

export interface LogQuery {
  from?: string | null;
  search?: string | null;
  author?: string | null;
  path?: string | null;
  skip?: number;
  limit?: number;
}

export interface LogPage {
  commits: Commit[];
  more: boolean;
  unpushed: string[];
}

export interface Stash {
  index: number;
  hash: string;
  date: number;
  branch: string | null;
  message: string;
}

export type Block =
  | { kind: "same"; lines: string[] }
  | { kind: "differs"; ours: string[]; base: string[] | null; theirs: string[] };

export type Choice = "ours" | "theirs" | "both" | "both_reversed" | "later";
export type Side = "ours" | "theirs" | "as_it_is" | "again";
export type Pick = "stage" | "unstage" | "discard";

/** Some lines of a hunk, or all of it. */
export interface Part {
  hunk: number;
  lines?: number[];
}

/** What separates two commits, for a deploy. */
export interface Compare {
  commits: Commit[];
  more: boolean;
  lost: number;
  files: CommitFile[];
  migrations: string[];
  lockfiles: string[];
  cipi_yml: boolean;
  env_example: boolean;
}

export type Action =
  | { do: "stage" | "unstage" | "discard"; paths: string[] }
  | { do: "stage_all" | "unstage_all" | "undo" | "fetch" | "pull" | "push" | "skip" | "abort" }
  | { do: "pick"; paths: string[]; pick: Pick; digest: string; context?: number | null; parts: Part[] }
  | { do: "ignore"; path: string }
  | { do: "commit"; message: string; amend?: boolean; anyway?: boolean }
  | { do: "switch"; branch: string; stash?: boolean }
  | { do: "create_branch"; name: string; from?: string | null; switch?: boolean }
  | { do: "rename_branch"; from: string; to: string }
  | { do: "delete_branch"; name: string; force?: boolean; remote?: boolean }
  | { do: "delete_remote_branch"; name: string }
  | { do: "merge"; branch: string }
  | { do: "promote"; from: string; to: string }
  | { do: "cherry_pick" | "revert"; commit: string }
  | { do: "resolve"; path: string; side: Side }
  | { do: "resolve_blocks"; path: string; digest: string; choices: Choice[] }
  | { do: "continue"; message?: string | null }
  | { do: "stash"; message?: string; paths?: string[] }
  | { do: "stash_apply"; hash: string; drop?: boolean }
  | { do: "stash_drop"; hash: string }
  | { do: "add_remote" | "set_remote"; name: string; url: string }
  | { do: "remove_remote"; name: string }
  | { do: "identity"; name: string; email: string; everywhere?: boolean };

export interface Outcome {
  message: string;
  conflicts: boolean;
  /** A page the remote suggests, usually to open a pull request. */
  link: string | null;
}

export const gitRepositories = (sites: { name: string; path: string }[]): Promise<Repository[]> =>
  call("git_repositories", { sites });
export const gitAdd = (path: string): Promise<Repository> => call("git_add", { path });
export const gitInit = (path: string): Promise<Repository> => call("git_init", { path });
export const gitForget = (repo: string): Promise<void> => call("git_forget", { repo });
export const gitTrust = (repo: string): Promise<void> => call("git_trust", { repo });
export const gitSummary = (repo: string): Promise<Summary> => call("git_summary", { repo });
export const gitSnapshot = (repo: string): Promise<Snapshot> => call("git_snapshot", { repo });
export const gitBranches = (repo: string): Promise<Branch[]> => call("git_branches", { repo });
export const gitLog = (repo: string, query: LogQuery): Promise<LogPage> => call("git_log", { repo, query });
export const gitCommit = (repo: string, hash: string): Promise<CommitDetail> => call("git_commit", { repo, hash });
export const gitDiff = (repo: string, target: DiffTarget, options: DiffOptions = {}): Promise<FileDiff[]> =>
  call("git_diff", { repo, target, options });
export const gitStashes = (repo: string): Promise<Stash[]> => call("git_stashes", { repo });
export const gitStashFiles = (repo: string, hash: string): Promise<CommitFile[]> =>
  call("git_stash_files", { repo, hash });
export const gitConflict = (repo: string, path: string): Promise<{ blocks: Block[]; digest: string }> =>
  call("git_conflict", { repo, path });
/** Null when one of the commits is not here. */
export const gitCompare = (repo: string, from: string, to: string): Promise<Compare | null> =>
  call("git_compare", { repo, from, to });
export const gitAct = (repo: string, action: Action, task: string | null = null): Promise<Outcome> =>
  call("git_act", { repo, action, task });
export const gitClone = (url: string, parent: string, name: string, task: string): Promise<Repository> =>
  call("git_clone", { url, parent, name, task });
export const gitCancel = (task: string): Promise<void> => call("git_cancel", { task });
export const gitOpenInIde = (repo: string, path: string | null, ide: string): Promise<void> =>
  call("git_open_in_ide", { repo, path, ide });
