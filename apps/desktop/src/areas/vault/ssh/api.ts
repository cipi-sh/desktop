/**
 * The typed client of `src-tauri/src/areas/ssh/`. Nothing here carries a saved
 * password or a private key: they go from the vault to the server in Rust.
 */
import { Channel } from "@tauri-apps/api/core";

import type { Environment, SshData } from "@/areas/vault/api";
import { call } from "@/ipc/client";

export type SshMethod = "agent" | "password" | "key" | "key_file";

/** An SSH item as lists and details show it. */
export interface ConnectionDetails {
  id: string;
  host: string;
  port: number;
  username: string;
  method: SshMethod;
  key_id: string | null;
  key_path: string | null;
  jump_id: string | null;
  directory: string;
  startup_command: string;
  environment: Environment;
}

export interface KeyDetails {
  id: string;
  algorithm: string;
  fingerprint: string;
  public_key: string;
  has_passphrase: boolean;
  /** The connections that sign in with it. */
  used_by: string[];
}

export interface KnownHost {
  host: string;
  port: number;
  algorithm: string;
  fingerprint: string;
  added_at: number;
}

export interface Snippet {
  /** Empty for a new one. */
  id: string;
  /** Null for every connection. */
  connection_id: string | null;
  name: string;
  command: string;
  updated_at: number;
}

export interface SshBook {
  connections: ConnectionDetails[];
  keys: KeyDetails[];
  known_hosts: KnownHost[];
  snippets: Snippet[];
  /** How many keys the user's own `~/.ssh/known_hosts` has. */
  known_hosts_file: number;
  /** Who a connection without a user signs in as. */
  local_user: string;
}

/** What to connect to. */
export type SshSource =
  | { kind: "item"; id: string }
  | { kind: "draft"; data: SshData }
  | { kind: "adhoc"; host: string; port: number; username: string };

export interface HostKey {
  host: string;
  port: number;
  algorithm: string;
  fingerprint: string;
}

export interface KnownKey {
  algorithm: string;
  fingerprint: string;
  revoked: boolean;
  source: { kind: "cipi" } | { kind: "known_hosts"; path: string; line: number };
}

export interface Question {
  host: string;
  title: string;
  instructions: string;
  prompts: { label: string; hidden: boolean }[];
}

export type HostKeyProblem = "unknown" | "changed" | "revoked";

export type SshEvent =
  | { event: "stage"; stage: "reaching"; host: string; port: number; via: string | null }
  | { event: "stage"; stage: "recognised"; key: HostKey; known: KnownKey }
  | { event: "stage"; stage: "signing_in"; host: string; username: string; method: string }
  | { event: "stage"; stage: "banner"; host: string; text: string }
  | { event: "stage"; stage: "signed_in"; host: string }
  | { event: "question"; question: Question }
  | { event: "host_key"; key: HostKey; known: KnownKey | null; problem: HostKeyProblem }
  | { event: "closed"; reason: string };

function listening<T>(handler: (message: T) => void): Channel<T> {
  const channel = new Channel<T>();
  channel.onmessage = handler;
  return channel;
}

export const sshBook = (): Promise<SshBook> => call("ssh_book");

/** Returns the session's id. `onEvent` goes on until the connection ends. */
export const sshConnect = (
  source: SshSource,
  attempt: string,
  onEvent: (event: SshEvent) => void,
): Promise<string> => call("ssh_connect", { source, attempt, events: listening(onEvent) });
export const sshTest = (source: SshSource, attempt: string, onEvent: (event: SshEvent) => void): Promise<void> =>
  call("ssh_test", { source, attempt, events: listening(onEvent) });
/** Null gives up. */
export const sshAnswer = (attempt: string, answers: string[] | null): Promise<void> =>
  call("ssh_answer", { attempt, answers });
export const sshCancel = (attempt: string): Promise<void> => call("ssh_cancel", { attempt });
export const sshDisconnect = (session: string): Promise<void> => call("ssh_disconnect", { session });
export const sshDisconnectAll = (): Promise<void> => call("ssh_disconnect_all");

export const sshTrustHost = (key: HostKey): Promise<void> => call("ssh_trust_host", { key });
export const sshForgetHost = (host: string, port: number): Promise<void> => call("ssh_forget_host", { host, port });
export const sshSaveSnippet = (snippet: Snippet): Promise<string> => call("ssh_save_snippet", { snippet });
export const sshDeleteSnippet = (id: string): Promise<void> => call("ssh_delete_snippet", { id });

/** A host of `~/.ssh/config`. */
export interface ConfigHost {
  alias: string;
  host: string;
  port: number;
  username: string;
  key_file: string | null;
  jump: string[];
  /** Whether the vault has it. */
  saved: boolean;
}

export const sshConfigHosts = (): Promise<ConfigHost[]> => call("ssh_config_hosts");
/** Returns how many connections that made, jump hosts included. */
export const sshConfigImport = (aliases: string[], projectId: string | null): Promise<number> =>
  call("ssh_config_import", { aliases, projectId });

export type KeyKind = "ed25519" | "ecdsa" | "rsa";

export interface KeyDraft {
  name: string;
  project_id: string | null;
  passphrase: string;
}

/** Both return the id of the new vault item. */
export const sshGenerateKey = (kind: KeyKind, draft: KeyDraft): Promise<string> =>
  call("ssh_generate_key", { kind, draft });
export const sshImportKey = (
  source: { kind: "text"; text: string } | { kind: "file"; path: string },
  draft: KeyDraft,
): Promise<string> => call("ssh_import_key", { source, draft });
export const sshInstallKey = (
  keyId: string,
  source: SshSource,
  attempt: string,
  onEvent: (event: SshEvent) => void,
): Promise<"added" | "present"> =>
  call("ssh_install_key", { keyId, source, attempt, events: listening(onEvent) });

export interface LocalKey {
  path: string;
  locked: boolean;
  algorithm: string | null;
  fingerprint: string | null;
}

/** What this computer has to sign in with. */
export interface WaysIn {
  /** Null when no agent is running. */
  agent: { comment: string; algorithm: string; fingerprint: string }[] | null;
  files: LocalKey[];
}

export const sshWaysIn = (): Promise<WaysIn> => call("ssh_ways_in");

export type ShellEnd =
  | { event: "exit"; status: number | null; signal: string | null }
  | { event: "lost"; reason: string };

/** Opens a terminal: output arrives as bytes, its end as a {@link ShellEnd}. */
export const sshShellOpen = (
  session: string,
  size: { columns: number; rows: number },
  directory: string | null,
  onOutput: (bytes: Uint8Array) => void,
  onEnd: (end: ShellEnd) => void,
): Promise<string> =>
  call("ssh_shell_open", {
    session,
    ...size,
    directory,
    output: listening<ArrayBuffer | ShellEnd>((message) => {
      if ("event" in message) onEnd(message);
      else onOutput(new Uint8Array(message));
    }),
  });
export const sshShellWrite = (shell: string, text: string): Promise<void> => call("ssh_shell_write", { shell, text });
export const sshShellResize = (shell: string, columns: number, rows: number): Promise<void> =>
  call("ssh_shell_resize", { shell, columns, rows });
/** Says how many bytes of output have been drawn since the last time. */
export const sshShellAck = (shell: string, bytes: number): Promise<void> => call("ssh_shell_ack", { shell, bytes });
export const sshShellClose = (shell: string): Promise<void> => call("ssh_shell_close", { shell });

export type EntryKind = "folder" | "file" | "link" | "other";

export interface FileEntry {
  name: string;
  path: string;
  kind: EntryKind;
  size: number;
  modified: number | null;
  mode: number | null;
  owner: string;
  group: string;
  link: { target: string; kind: EntryKind | null } | null;
}

export interface Folder {
  path: string;
  entries: FileEntry[];
  truncated: boolean;
  home: string;
  /** Free and total bytes. */
  space: [number, number] | null;
}

export type TextRead =
  | { kind: "text"; path: string; text: string; version: string; line_ends: "lf" | "crlf" | "mixed" }
  | { kind: "binary"; size: number }
  | { kind: "too_large"; size: number; limit: number };

/** Null lists where the connection starts. */
export const sshFilesList = (session: string, path: string | null): Promise<Folder> =>
  call("ssh_files_list", { session, path });
export const sshFilesCreate = (session: string, path: string, folder: boolean): Promise<void> =>
  call("ssh_files_create", { session, path, folder });
export const sshFilesRename = (session: string, from: string, to: string): Promise<void> =>
  call("ssh_files_rename", { session, from, to });
export const sshFilesMode = (session: string, paths: string[], mode: number, inside: boolean): Promise<void> =>
  call("ssh_files_mode", { session, paths, mode, inside });
export const sshFilesRead = (session: string, path: string): Promise<TextRead> =>
  call("ssh_files_read", { session, path });
/** Returns the new version. Fails with `changed` when it is not `version` any more; null saves anyway. */
export const sshFilesWrite = (
  session: string,
  path: string,
  text: string,
  crlf: boolean,
  version: string | null,
): Promise<string> => call("ssh_files_write", { session, path, text, crlf, version });
export const sshFilesTaken = (session: string, folder: string, names: string[]): Promise<string[]> =>
  call("ssh_files_taken", { session, folder, names });
export const sshLocalTaken = (folder: string, names: string[]): Promise<string[]> =>
  call("ssh_local_taken", { folder, names });

export type Conflict = "replace" | "skip" | "keep_both";

export type Job =
  | { kind: "upload"; sources: string[]; folder: string; conflict: Conflict }
  | { kind: "download"; sources: string[]; folder: string; conflict: Conflict }
  | { kind: "delete"; paths: string[] };

export interface Progress {
  /** 0 while they are being counted. */
  files: number;
  files_done: number;
  bytes: number;
  bytes_done: number;
  skipped: number;
  failed: number;
  current: string;
  failures: { name: string; reason: string }[];
  state: "running" | "done" | "cancelled" | "failed";
  problem: string | null;
}

/** Returns the job's id at once; `onProgress` follows it to its end. */
export const sshTransferStart = (session: string, job: Job, onProgress: (progress: Progress) => void): Promise<string> =>
  call("ssh_transfer_start", { session, job, progress: listening(onProgress) });
export const sshTransferCancel = (transfer: string): Promise<void> => call("ssh_transfer_cancel", { transfer });
