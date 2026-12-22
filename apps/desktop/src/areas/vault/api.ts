/**
 * The typed client of the vault: `src-tauri/src/areas/vault.rs`, and the wire
 * types of `crates/cipi-vault/src/model.rs`. Lists carry no secrets; ask for
 * one item (`vaultItem`) when its secrets are needed, and let it go after.
 */
import { call } from "@/ipc/client";

export type ItemKind = "login" | "token" | "note" | "ssh" | "ssh_key" | "database";
export type Environment = "none" | "production" | "staging" | "development";
export type Engine = "mysql" | "mariadb" | "postgres" | "sqlite" | "redis";
export type TlsMode = "prefer" | "off" | "verify";
export type KeyStore = "keychain" | "secret_service" | "file" | "memory";

export type VaultStatus = { key_store: KeyStore } & (
  | { state: "open"; protection: "system" | "password" }
  | { state: "locked"; reason: "password" | "key_missing" | "damaged" | "newer" }
);

export interface Project {
  id: string;
  name: string;
  notes: string;
  created_at: number;
  updated_at: number;
}

/** An item as lists show it. */
export interface ItemSummary {
  id: string;
  kind: ItemKind;
  name: string;
  /** The second line: a username, a host, a database. */
  detail: string;
  project_id: string | null;
  folder: string;
  favorite: boolean;
  tags: string[];
  environment: Environment;
  created_at: number;
  updated_at: number;
  last_used_at: number | null;
  trashed_at: number | null;
  url: string | null;
  has_totp: boolean;
  engine: Engine | null;
}

export interface VaultContents {
  projects: Project[];
  items: ItemSummary[];
}

export interface CustomField {
  label: string;
  value: string;
  hidden: boolean;
}

export interface LoginData {
  kind: "login";
  username: string;
  password: string;
  urls: string[];
  totp: string;
  fields: CustomField[];
  /** Kept by the vault: what a draft says here is ignored. */
  history: { password: string; replaced_at: number }[];
}

export interface TokenData {
  kind: "token";
  secret: string;
  url: string;
  /** `YYYY-MM-DD`, empty for never. */
  expires_on: string;
}

export type SshAuth =
  | { method: "agent" }
  | { method: "password"; password: string }
  | { method: "key"; key_id: string }
  | { method: "key_file"; path: string; passphrase: string };

export interface SshData {
  kind: "ssh";
  host: string;
  port: number;
  username: string;
  auth: SshAuth;
  jump_id: string | null;
  directory: string;
  startup_command: string;
  environment: Environment;
}

export interface SshKeyData {
  kind: "ssh_key";
  private_key: string;
  passphrase: string;
  public_key: string;
  fingerprint: string;
  algorithm: string;
}

export interface DatabaseData {
  kind: "database";
  engine: Engine;
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  path: string;
  tls: TlsMode;
  ssh_id: string | null;
  read_only: boolean;
  environment: Environment;
}

export type ItemData = LoginData | TokenData | { kind: "note" } | SshData | SshKeyData | DatabaseData;

export interface ItemDraft {
  /** Null makes a new item. */
  id: string | null;
  project_id: string | null;
  folder: string;
  name: string;
  favorite: boolean;
  tags: string[];
  notes: string;
  data: ItemData;
}

/** One item, secrets included. */
export interface VaultItem extends Omit<ItemDraft, "id"> {
  id: string;
  created_at: number;
  updated_at: number;
  last_used_at: number | null;
  trashed_at: number | null;
}

export const vaultStatus = (): Promise<VaultStatus> => call("vault_status");
export const vaultUnlock = (password: string): Promise<VaultStatus> => call("vault_unlock", { password });
export const vaultLock = (): Promise<VaultStatus> => call("vault_lock");
export const vaultSetPassword = (current: string | null, password: string | null): Promise<VaultStatus> =>
  call("vault_set_password", { current, password });
/** Returns where the file nobody could open was kept. */
export const vaultStartOver = (): Promise<string | null> => call("vault_start_over");

export const vaultContents = (): Promise<VaultContents> => call("vault_contents");
export const vaultItem = (id: string): Promise<VaultItem> => call("vault_item", { id });
/** Returns the item's id. */
export const vaultSaveItem = (draft: ItemDraft): Promise<string> => call("vault_save_item", { draft });
export const vaultDuplicateItem = (id: string): Promise<string> => call("vault_duplicate_item", { id });
export const vaultSetFavorite = (id: string, favorite: boolean): Promise<void> =>
  call("vault_set_favorite", { id, favorite });
export const vaultTrashItems = (ids: string[]): Promise<void> => call("vault_trash_items", { ids });
export const vaultRestoreItems = (ids: string[]): Promise<void> => call("vault_restore_items", { ids });
/** Deletes trashed items for good; null empties the trash. */
export const vaultPurgeItems = (ids: string[] | null): Promise<number> => call("vault_purge_items", { ids });
