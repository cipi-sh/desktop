/** The typed client of `src-tauri/src/areas/mcp/`. */
import { Channel } from "@tauri-apps/api/core";

import { call } from "@/ipc/client";

/** A variable of a command, or a header of an address. */
export interface Field {
  name: string;
  /** Empty for a secret: those never come back here. */
  value: string;
  secret: boolean;
  label?: string;
  hint?: string;
  optional?: boolean;
}
export type Reach =
  | { kind: "command"; command: string; args: string[]; env: Field[] }
  | { kind: "address"; url: string; headers: Field[] };
export type Draft = { name: string } & Reach;
export interface Tool {
  name: string;
  about: string;
  /** It says it changes nothing. */
  looks: boolean;
}
export interface Offer {
  title: string | null;
  version: string | null;
  tools: Tool[];
}
/** For every project, for this one, or in a file of this one. */
export type Origin = "everywhere" | "project" | "file";
export type Server = Draft & {
  id: string;
  on: boolean;
  free?: boolean;
  given?: string[];
  signed?: boolean;
  offer?: Offer;
  tried?: number;
  bundle?: boolean;
  from: Origin;
  file: string | null;
  fields: Field[];
  missing: string[];
  /** How it is written in the file, for who says yes to it. */
  written: string | null;
  allowed: boolean;
  /** Another one with its name takes its place. */
  hidden: boolean;
};
export interface List {
  servers: Server[];
  trouble: string | null;
}
export interface Opened {
  name: string;
  servers: Draft[];
  bundle: string | null;
}
export interface Found {
  program: string;
  name: string;
  what: string;
  here: boolean;
}
export type Own = Draft & { place: string };
export interface Around {
  others: Found[];
  project: Own[];
}
export type Saved = Draft & { id?: string; free: boolean; bundle?: string | null };
/** `null` is every project. */
export type Site = string | null;

export const listServers = (site: Site): Promise<List> => call("mcp_list", { site });
export const readPasted = (text: string): Promise<Draft[]> => call("mcp_read", { text });
/** Opens the dialog of the system: a file, or a `whole` folder. */
export const chooseServer = (whole: boolean): Promise<Opened | null> => call("mcp_choose", { whole });
export const saveServer = (site: Site, server: Saved): Promise<string> => call("mcp_save", { site, server });
export const removeServer = (site: Site, id: string): Promise<void> => call("mcp_remove", { site, id });
export const turnServer = (site: Site, id: string, on: boolean): Promise<void> => call("mcp_turn", { site, id, on });
export const freeServer = (site: Site, id: string, free: boolean): Promise<void> => call("mcp_free", { site, id, free });
export const allowServer = (site: string, id: string, written: string, values: Record<string, string>): Promise<void> =>
  call("mcp_allow", { site, id, written, values });
export const moveServer = (site: string, id: string, to: Origin): Promise<string> => call("mcp_move", { site, id, to });
export const tryServer = (site: Site, id: string): Promise<Offer> => call("mcp_try", { site, id });
/** Ends when the user is back from the browser. `onPage` gets what to open. */
export function signIn(site: Site, id: string, onPage: (url: string) => void): Promise<void> {
  const page = new Channel<string>();
  page.onmessage = onPage;
  return call("mcp_sign", { site, id, page });
}
export const stopSignIn = (): Promise<void> => call("mcp_sign_stop");
export const signOut = (site: Site, id: string): Promise<void> => call("mcp_sign_out", { site, id });
export const lookAround = (site: Site): Promise<Around> => call("mcp_around", { site });
export const importServers = (site: Site, chosen: { program: string; name: string }[]): Promise<number> =>
  call("mcp_import", { site, chosen });
