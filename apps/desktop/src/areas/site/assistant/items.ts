/** What a conversation is made of, whichever program answers. */
import type { KeptChange } from "../api";
import type { Agent, Mode } from "./api";

export type ToolKind = "read" | "edit" | "write" | "run" | "search" | "web" | "agent" | "plan" | "other";
export type ToolState = "running" | "waiting" | "done" | "failed" | "declined";

export interface ToolItem {
  kind: "tool";
  id: string;
  tool: ToolKind;
  /** What it does, in a few words: the path, the command, the pattern. */
  title: string;
  /** Why, when the assistant says so. */
  detail: string;
  state: ToolState;
  /** What came out, cut when it is long. */
  output: string;
  /** The file it is about, in the site. */
  path: string | null;
  /** A change as what was there and what takes its place. */
  change: { before: string; after: string } | null;
  /** How many steps an assistant of the assistant took. */
  steps: number;
}
export interface Todo {
  text: string;
  state: "pending" | "doing" | "done";
}
export type Item =
  | { kind: "user"; id: string; text: string; files: string[]; moment: string | null }
  | { kind: "text"; id: string; text: string; live: boolean }
  | { kind: "thinking"; id: string; text: string; live: boolean }
  | { kind: "todo"; id: string; list: Todo[] }
  | { kind: "note"; id: string; tone: "info" | "bad"; text: string; signIn: boolean }
  /** What the turn left different, since `moment`. */
  | { kind: "changes"; id: string; moment: string; files: KeptChange[]; undone: boolean }
  | ToolItem;

export interface Question {
  question: string;
  header: string;
  multiSelect: boolean;
  options: { label: string; description: string }[];
}
/** What the assistant waits for. */
export interface Ask {
  /** Names the question for the program. */
  request: string;
  tool: string;
  input: Record<string, unknown>;
  /** What is shown of it. */
  item: ToolItem;
  reason: string;
  questions: Question[] | null;
  /** The text of a plan to approve. */
  plan: string | null;
  /** What to change so that it is not asked again. */
  rules: unknown[];
}

export interface Chat {
  id: string;
  title: string;
  agent: Agent;
  account: string;
  mode: Mode;
  model: string | null;
  effort: string | null;
  /** The program's own name for the conversation, to go on with it. */
  session: string | null;
  items: Item[];
  changed: number;
  state: "idle" | "working" | "waiting" | "failed";
  ask: Ask | null;
  /** Written while it worked, sent when it is done. */
  next: { text: string; files: string[] } | null;
  /** How much of what it can hold in mind is taken. */
  memory: { used: number; size: number } | null;
  /** Dollars so far, for an account billed by use. */
  cost: number;
  /** The MCP servers it was said to go without, and why: once is enough. */
  without?: string[];
}

const OUTPUT = 20_000;
export const cut = (text: string): string =>
  text.length <= OUTPUT ? text : `${text.slice(0, OUTPUT / 2)}\n\n… ${(text.length - OUTPUT).toLocaleString("en-US")} characters left out …\n\n${text.slice(-OUTPUT / 2)}`;

let count = 0;
export const itemId = (): string => `i${Date.now().toString(36)}${(count++).toString(36)}`;

export function newTool(id: string, tool: ToolKind, title: string, more: Partial<ToolItem> = {}): ToolItem {
  return { kind: "tool", id, tool, title, detail: "", state: "running", output: "", path: null, change: null, steps: 0, ...more };
}
export const findTool = (chat: Chat, id: unknown): ToolItem | undefined =>
  chat.items.find((i): i is ToolItem => i.kind === "tool" && i.id === id);

/** Adds to the text being written, or starts one. */
export function write(chat: Chat, kind: "text" | "thinking", more: string): void {
  const last = chat.items[chat.items.length - 1];
  if (last?.kind === kind && last.live) last.text += more;
  else if (more) chat.items.push({ kind, id: itemId(), text: more, live: true });
}
/** Ends the text being written with what it is in full. */
export function wrote(chat: Chat, kind: "text" | "thinking", whole: string): void {
  for (let i = chat.items.length - 1; i >= 0; i -= 1) {
    const item = chat.items[i];
    if (item?.kind === kind && item.live) {
      if (whole) item.text = whole;
      item.live = false;
      return;
    }
    if (item?.kind === "user") break;
  }
  if (whole.trim()) chat.items.push({ kind, id: itemId(), text: whole, live: false });
}
export function note(chat: Chat, tone: "info" | "bad", text: string): void {
  const signIn = tone === "bad" && /log ?in|logged|sign(ed)? in|api key|authenticat|unauthori[sz]ed|\b401\b/i.test(text);
  chat.items.push({ kind: "note", id: itemId(), tone, text, signIn });
}
/** Says which MCP servers it goes without, once each. */
export function goesWithout(chat: Chat, servers: { name: string; why: string }[]): void {
  const said = (chat.without ??= []);
  const fresh = servers.map((s) => `Without ${s.name}. ${s.why}`).filter((line) => !said.includes(line));
  if (!fresh.length) return;
  said.push(...fresh);
  note(chat, "info", fresh.join("\n"));
}
export function setTodos(chat: Chat, list: Todo[]): void {
  const last = chat.items.map((i) => i.kind).lastIndexOf("user");
  const now = chat.items.find((i, at) => i.kind === "todo" && at > last);
  if (now?.kind === "todo") now.list = list;
  else chat.items.push({ kind: "todo", id: itemId(), list });
}
/** Nothing is being written or run any more. */
export function settle(chat: Chat, state: "done" | "failed" = "done"): void {
  for (const item of chat.items) {
    if ((item.kind === "text" || item.kind === "thinking") && item.live) item.live = false;
    if (item.kind === "tool" && (item.state === "running" || item.state === "waiting")) item.state = state;
  }
  chat.ask = null;
}

/** What a conversation needs of the files around it: `@` offers the paths. */
export interface Around {
  code: { site: string; paths: string[]; recent: string[] };
  readPaths: () => Promise<unknown>;
  look: () => Promise<unknown>;
}
/** The folder a conversation works in, or those of many projects. */
export type Ground = string | { name: string; root: string }[];
/** A path as the site knows it, when it is in the site. Of many projects, it
 *  starts with the name of the one: `shop/app/User.php`. */
export function inSite(path: string, ground: Ground): string {
  if (typeof ground === "string") return path.startsWith(`${ground}/`) ? path.slice(ground.length + 1) : path;
  const mine = ground.filter((g) => path === g.root || path.startsWith(`${g.root}/`)).sort((a, b) => b.root.length - a.root.length)[0];
  return mine ? mine.name + path.slice(mine.root.length) : path;
}

export type Json = Record<string, unknown>;
export const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
export const str = (value: unknown): string => (typeof value === "string" ? value : "");
export const num = (value: unknown): number => (typeof value === "number" ? value : 0);
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
