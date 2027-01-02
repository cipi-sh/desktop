/**
 * A link of `cipi link`, a server or an app for the vault:
 * `src-tauri/src/areas/vault/link.rs`. Any page of the app can ask for the
 * dialog; `CipiLinkDialog` shows it.
 */
import { readonly, ref } from "vue";

import { call } from "@/ipc/client";

import type { Engine, Environment, ItemKind, SshAuth } from "./api";

export interface LinkItem {
  id: string;
  kind: ItemKind;
  name: string;
  detail: string;
  engine: Engine | null;
  database: string | null;
  /** The SSH connection a database is reached through. */
  through: string | null;
  action: "add" | "update" | "nothing";
  changes: ("password" | "sign_in" | "port")[];
  /** The vault's own changed after the link was made. */
  older: boolean;
  taken: boolean;
  /** It cannot come without this SSH connection, which was left out. */
  needs: string | null;
  /** The server takes a key here: whose, is the user's to say. */
  asks_key: boolean;
}

export interface LinkPreview {
  kind: "server" | "app";
  name: string;
  server: string;
  host: string;
  domain: string;
  environment: Environment;
  made_at: number | null;
  folder: string;
  items: LinkItem[];
  left_out: { name: string; reason: string }[];
  api: { url: string; name: string; expires: string | null } | null;
}

export interface LinkChoices {
  project_id: string | null;
  environment: Environment;
  taken: Record<string, boolean>;
  sign_in: Record<string, SshAuth>;
}

export interface LinkOutcome {
  added: number;
  updated: number;
  ssh_id: string | null;
  database_id: string | null;
}

/** The link that was clicked, once. */
export const linkArrived = (): Promise<string | null> => call("vault_link_arrived");
/** Fails with what is wrong with a pasted link. */
export const linkCheck = (link: string): Promise<void> => call("vault_link_check", { link });
/** Fails with the code `locked` once the link is open and the vault is not. */
export const linkOpen = (link: string, code: string): Promise<LinkPreview> => call("vault_link_open", { link, code });
export const linkPreview = (choices: LinkChoices): Promise<LinkPreview> => call("vault_link_preview", { choices });
export const linkApply = (choices: LinkChoices): Promise<LinkOutcome> => call("vault_link_apply", { choices });
export const linkClose = (): Promise<void> => call("vault_link_close");
export const linkOnClipboard = (): Promise<boolean> => call("vault_link_on_clipboard");
export const linkClearClipboard = (): Promise<void> => call("vault_link_clear_clipboard");

const asked = ref(false);

/** Whether the dialog is asked for. */
export const askedForLink = readonly(asked);

/** Opens the dialog where a link is pasted. */
export function pasteCipiLink(): void {
  asked.value = true;
}
export function leaveCipiLink(): void {
  asked.value = false;
}

const PLAIN_CODE = /\s([0-9A-Za-z]{5}(?:-[0-9A-Za-z]{5}){4})(?=\s|$)/;

/** The code in what was pasted with the link, when the whole of what the
 *  server printed was copied. */
export function codeIn(pasted: string): string {
  const link = pasted.indexOf("cipi://link/");
  return (link < 0 ? null : PLAIN_CODE.exec(pasted.slice(link)))?.[1] ?? "";
}
