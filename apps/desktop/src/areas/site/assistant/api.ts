/** The typed client of `src-tauri/src/areas/assistants.rs`. */
import { Channel } from "@tauri-apps/api/core";

import { call } from "@/ipc/client";

import { sendBytes } from "../api";

export type Agent = "claude" | "codex" | "cursor";
export type Mode = "plan" | "ask" | "edit" | "auto";

export interface Installed {
  agent: Agent;
  installed: boolean;
  version: string | null;
  /** The command its maker gives to install it. */
  install: string;
}
export interface Account {
  id: string;
  agent: Agent;
  /** `local` is a model of this computer: nobody pays. */
  pays: "subscription" | "key" | "local";
  name: string;
  /** The sign-in the program uses in the user's terminal too. */
  usual?: boolean;
}
export interface ReadyAccount extends Account {
  ready: boolean;
  who: string | null;
}
export interface Overview {
  assistants: Installed[];
  accounts: ReadyAccount[];
}
export interface Turn {
  site: string;
  account: string;
  mode: Mode;
  model: string | null;
  effort: string | null;
  session: string | null;
  prompt: string;
  context: string;
  allowed: string[];
  pictures: string[];
  /** For the agent of every project. */
  among?: string[];
  cipi?: boolean;
}
export type Said =
  | { event: "line"; line: string }
  /** The MCP servers it goes without, and why. */
  | { event: "without"; servers: { id: string; name: string; why: string }[] }
  | { event: "end"; status: number | null; complaint: string };
export interface Heading {
  id: string;
  title: string;
  agent: Agent;
  changed: number;
}

export const assistantsOverview = (): Promise<Overview> => call("assistants_overview");
/** With a key it is billed by use, without one it is a subscription to sign in. */
export const addAccount = (agent: Agent, name: string, key: string | null): Promise<Account> =>
  call("assistant_account_add", { agent, name, key });
export const removeAccount = (id: string): Promise<void> => call("assistant_account_remove", { id });
/** What to run in a terminal to sign in, or out. */
export const signCommand = (id: string, out = false): Promise<{ run: string; env: Record<string, string> }> =>
  call("assistant_sign", { id, out });
export const assistantModels = (id: string): Promise<string[]> => call("assistant_models", { id });

export function startTurn(turn: Turn, onSaid: (said: Said) => void): Promise<string> {
  const output = new Channel<Said>();
  output.onmessage = onSaid;
  return call("assistant_start", { turn, output });
}
/** Gives a run a message, or the answer to what it asked. */
export const tellRun = (run: string, line: unknown): Promise<void> => call("assistant_tell", { run, line });
/** Says there is nothing more to hear, so that it ends. */
export const letGo = (run: string): Promise<void> => call("assistant_done", { run });
export const stopRun = (run: string): Promise<void> => call("assistant_stop", { run });

export const listChats = (site: string): Promise<Heading[]> => call("assistant_chats", { site });
export const readChat = (site: string, id: string): Promise<unknown> => call("assistant_chat", { site, id });
export const saveChat = (site: string, id: string, chat: unknown): Promise<void> =>
  call("assistant_chat_save", { site, id, chat });
export const removeChat = (site: string, id: string): Promise<void> => call("assistant_chat_remove", { site, id });
/** Keeps a file for a conversation, outside the site. Returns where it is. */
export const attachFile = (site: string, chat: string, name: string, bytes: Uint8Array): Promise<string> =>
  sendBytes("assistant_attach", { site, chat, name }, bytes);
