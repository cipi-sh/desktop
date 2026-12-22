/** Small pure things the SSH screens share. */
import type { Environment, SshData } from "@/areas/vault/api";

import type { FileEntry } from "./api";

/** A reason on its own, as a sentence: errors use the same ones after a colon. */
export const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `deploy@web.example.com:2222`, leaving out what is empty or the default. */
export function address(c: { username: string; host: string; port: number }): string {
  const user = c.username ? `${c.username}@` : "";
  return c.port === 22 || !c.port ? `${user}${c.host}` : `${user}${c.host}:${c.port}`;
}

/** The same as a command to paste elsewhere. */
export function sshCommand(c: { username: string; host: string; port: number }, jump: { username: string; host: string; port: number }[] = []): string {
  const parts = ["ssh"];
  if (jump.length) parts.push("-J", jump.map(address).join(","));
  if (c.port && c.port !== 22) parts.push("-p", String(c.port));
  parts.push(c.username ? `${c.username}@${c.host}` : c.host);
  return parts.join(" ");
}

export interface PastedAddress {
  host: string;
  port?: number;
  username?: string;
  key_file?: string;
}

/**
 * What a pasted `ssh -p 2222 -i ~/.ssh/key deploy@web.example.com`,
 * `ssh://deploy@web:2222` or `deploy@web:2222` says. Null when it is only a
 * host name, or nothing like an address.
 */
export function parseAddress(text: string): PastedAddress | null {
  const trimmed = text.trim();
  if (!trimmed || /[\n\r]/.test(trimmed)) return null;
  const words = trimmed.split(/\s+/);
  const found: PastedAddress = { host: "" };
  const command = words[0] === "ssh";
  if (command) words.shift();
  else if (words.length > 1) return null;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const option = /^-([pilJoFLRDbcmSEWwIOQeB])(.*)$/.exec(word);
    if (option && command) {
      const value = option[2] || words[++i] || "";
      if (option[1] === "p") found.port = Number(value);
      if (option[1] === "i") found.key_file = value;
      if (option[1] === "l") found.username = value;
    } else if (word.startsWith("-") && command) {
      continue;
    } else {
      const bare = word.replace(/^ssh:\/\//, "").replace(/\/+$/, "");
      const match = /^(?:([^@\s]+)@)?(\[[0-9a-fA-F:.]+\]|[^:/@\s]+)(?::(\d+))?$/.exec(bare);
      if (!match) return null;
      found.host = match[2].replace(/^\[|\]$/g, "");
      if (match[1]) found.username = match[1];
      if (match[3]) found.port = Number(match[3]);
      break;
    }
  }
  if (!found.host) return null;
  if (found.port !== undefined && !(found.port > 0 && found.port < 65536)) delete found.port;
  const more = command || found.port !== undefined || found.username !== undefined || trimmed.includes("://");
  return more ? found : null;
}

export function emptySshData(): SshData {
  return {
    kind: "ssh",
    host: "",
    port: 22,
    username: "",
    auth: { method: "agent" },
    jump_id: null,
    directory: "",
    startup_command: "",
    environment: "none",
  };
}

/** What is wrong with a connection, by field. */
export function sshProblems(data: SshData): Partial<Record<"host" | "port" | "key", string>> {
  const problems: Partial<Record<"host" | "port" | "key", string>> = {};
  if (!data.host.trim()) problems.host = "Enter the host name or address of the server.";
  else if (/[\s/@]/.test(data.host.trim())) problems.host = "Only the host goes here, for example web.example.com.";
  if (!Number.isInteger(data.port) || data.port < 1 || data.port > 65535) {
    problems.port = "A port is a number from 1 to 65535.";
  }
  if (data.auth.method === "key" && !data.auth.key_id) problems.key = "Choose a key, or make one.";
  if (data.auth.method === "key_file" && !data.auth.path.trim()) problems.key = "Choose the key's file.";
  return problems;
}

export const ENVIRONMENTS: { value: Environment; label: string }[] = [
  { value: "none", label: "Not set" },
  { value: "production", label: "Production" },
  { value: "staging", label: "Staging" },
  { value: "development", label: "Development" },
];

export const METHOD_LABELS = {
  agent: "SSH agent or ~/.ssh",
  password: "Password",
  key: "Key in the vault",
  key_file: "Key file",
} as const;

/** `Ed25519`, `RSA`, for an algorithm of SSH. */
export function algorithmLabel(algorithm: string): string {
  if (algorithm.includes("ed25519")) return "Ed25519";
  if (algorithm.includes("rsa")) return "RSA";
  const curve = /nistp(\d+)/.exec(algorithm)?.[1];
  if (curve) return `ECDSA P-${curve}`;
  return algorithm;
}

/** `rwxr-xr-x`. */
export function permissions(mode: number | null): string {
  if (mode === null) return "";
  const bits = ["r", "w", "x"];
  let out = "";
  for (let i = 8; i >= 0; i--) out += (mode >> i) & 1 ? bits[(8 - i) % 3] : "-";
  return out;
}

export function octal(mode: number): string {
  return (mode & 0o7777).toString(8).padStart(3, "0");
}

export const isFolder = (entry: Pick<FileEntry, "kind" | "link">): boolean =>
  entry.kind === "folder" || entry.link?.kind === "folder";

/** `name` in `folder`. */
export const joinPath = (folder: string, name: string): string => `${folder.replace(/\/+$/, "")}/${name}`;

export const parentOf = (path: string): string => path.replace(/\/+[^/]*\/*$/, "") || "/";

/** The folders on the way to a path, the root first. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return [
    { name: "/", path: "/" },
    ...parts.map((name, i) => ({ name, path: `/${parts.slice(0, i + 1).join("/")}` })),
  ];
}

/** Why a name does not do, or null. */
export function nameProblem(name: string, taken: readonly string[] = []): string | null {
  if (!name.trim()) return "Enter a name.";
  if (name.includes("/")) return "A name can't have a slash in it.";
  if (name === "." || name === "..") return "That name is taken by the system.";
  if (taken.includes(name)) return `There is already something called ${name}.`;
  return null;
}

/** Text without the control characters that could press keys, or end the paste
 *  early and run what follows. */
export const pasteable = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");

export const lineCount = (text: string): number => text.replace(/\r?\n$/, "").split(/\r\n|\r|\n/).length;

/** `Copying 3 files` and the like. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** How long until something ends, roughly. */
export function timeLeft(bytesLeft: number, bytesPerSecond: number): string {
  if (bytesPerSecond <= 0 || bytesLeft <= 0) return "";
  const seconds = Math.ceil(bytesLeft / bytesPerSecond);
  if (seconds < 60) return `${seconds} s left`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min left`;
  return `${Math.floor(seconds / 3600)} h ${Math.ceil((seconds % 3600) / 60)} min left`;
}

/** `150 18.8% 6.3%`, as the theme writes its colours, for who only reads hex. */
export function hslToHex(hsl: string): string | null {
  const match = /^\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*$/.exec(hsl);
  if (!match) return null;
  const [h, s, l] = [Number(match[1]), Number(match[2]) / 100, Number(match[3]) / 100];
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** An id nothing else in this window has. */
export function uid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type SortKey = "name" | "size" | "modified" | "mode";

export interface Sort {
  key: SortKey;
  descending: boolean;
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** What a file list shows: folders first, sorted, without what is filtered out. */
export function shownEntries(
  entries: readonly FileEntry[],
  { sort, hidden, query }: { sort: Sort; hidden: boolean; query: string },
): FileEntry[] {
  const wanted = query.trim().toLowerCase();
  const by = (a: FileEntry, b: FileEntry): number => {
    if (sort.key === "size") return a.size - b.size;
    if (sort.key === "modified") return (a.modified ?? 0) - (b.modified ?? 0);
    if (sort.key === "mode") return (a.mode ?? 0) - (b.mode ?? 0);
    return 0;
  };
  return entries
    .filter((e) => (hidden || !e.name.startsWith(".")) && e.name.toLowerCase().includes(wanted))
    .sort((a, b) => {
      const folders = Number(isFolder(b)) - Number(isFolder(a));
      if (folders) return folders;
      const order = by(a, b) || collator.compare(a.name, b.name);
      return sort.descending ? -order : order;
    });
}

const SAME_YEAR = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const OTHER_YEAR = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });

/** `27 Nov, 10:41`, or `03 Feb 2024` when it is not of this year. */
export function dateLabel(epochSecs: number | null, now = new Date()): string {
  if (epochSecs === null) return "";
  const date = new Date(epochSecs * 1000);
  return (date.getFullYear() === now.getFullYear() ? SAME_YEAR : OTHER_YEAR).format(date);
}
