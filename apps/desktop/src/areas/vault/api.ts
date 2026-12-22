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
  /** The one-time codes it makes, by label; a label can be empty. */
  codes: string[];
  engine: Engine | null;
  /** The day a token expires, `YYYY-MM-DD`. */
  expires_on: string | null;
  /** The SSH item a connection goes through. */
  via: string | null;
}

/** Another item, by name. */
export interface Reference {
  id: string;
  name: string;
  kind: ItemKind;
}

export type Strength = "terrible" | "weak" | "fair" | "good" | "strong";

/** One line of an open item. */
export interface ItemField {
  /** Names it to `vaultCopy` and `vaultReveal`: `username`, `url:0`, `custom:2`. */
  key: string;
  /** The user's own label, for a custom field. */
  label?: string;
  /** Null when it is secret and has to be asked for. */
  value: string | null;
}

/** An open item without its secrets. */
export interface ItemView extends ItemSummary {
  fields: ItemField[];
  notes: string;
  strength: Strength | null;
  /** When each earlier password was replaced, newest first: `history:0`. */
  history: number[];
  same_password: Reference[];
  uses: Reference[];
  used_by: Reference[];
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

/** What makes one-time codes: a setup key, or the link of a QR code. */
export interface CodeKey {
  label: string;
  secret: string;
}

export interface LoginData {
  kind: "login";
  username: string;
  password: string;
  urls: string[];
  codes: CodeKey[];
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

/** Whether there is a vault yet. Does not open it. */
export const vaultExists = (): Promise<boolean> => call("vault_exists");
/** Someone is using the app: the vault does not lock for now. */
export const vaultActive = (): Promise<void> => call("vault_active");

export const vaultView = (id: string): Promise<ItemView> => call("vault_view", { id });
/** Copies a field in Rust. Returns after how many seconds it leaves the
 *  clipboard, or null when it stays. */
export const vaultCopy = (id: string, key: string): Promise<number | null> => call("vault_copy", { id, key });
/** Copies a secret the page already has, with the same care. */
export const vaultCopySecret = (text: string): Promise<number | null> => call("vault_copy_secret", { text });
export const vaultReveal = (id: string, key: string): Promise<string> => call("vault_reveal", { id, key });
export const vaultTouch = (id: string): Promise<void> => call("vault_touch", { id });

export interface OneTimeCode {
  code: string;
  seconds_left: number;
  period: number;
}

export const vaultCode = (id: string, at: number): Promise<OneTimeCode> => call("vault_code", { id, at });
export const vaultCopyCode = (id: string, at: number): Promise<number | null> => call("vault_copy_code", { id, at });
/** The code a secret being typed gives; fails with why it gives none. */
export const vaultCheckTotp = (secret: string): Promise<OneTimeCode> => call("vault_check_totp", { secret });

export type Recipe =
  | {
      kind: "characters";
      length: number;
      lowercase: boolean;
      uppercase: boolean;
      digits: boolean;
      symbols: boolean;
      /** Leaves out what looks alike: `l`, `1`, `O`, `0`. */
      readable: boolean;
    }
  | { kind: "words"; count: number; separator: string; capitalize: boolean; digit: boolean };

export interface Generated {
  password: string;
  bits: number;
}

export const vaultGenerate = (recipe: Recipe): Promise<Generated> => call("vault_generate", { recipe });
export const vaultStrength = (password: string, about: string[]): Promise<Strength> =>
  call("vault_strength", { password, about });

export interface KeyFacts {
  algorithm: string;
  public_key: string;
  fingerprint: string;
  /** Whether it needs a passphrase. */
  encrypted: boolean;
}

export const vaultKeyFacts = (text: string): Promise<KeyFacts> => call("vault_key_facts", { text });
export const vaultReadKey = (path: string): Promise<string> => call("vault_read_key", { path });

export const vaultMoveItems = (ids: string[], projectId: string | null, folder: string): Promise<void> =>
  call("vault_move_items", { ids, projectId, folder });
export const vaultTagItems = (ids: string[], tag: string): Promise<void> => call("vault_tag_items", { ids, tag });
/** Returns how many items moved with the folder. */
export const vaultRenameFolder = (projectId: string | null, from: string, to: string): Promise<number> =>
  call("vault_rename_folder", { projectId, from, to });

export interface ProjectDraft {
  id: string | null;
  name: string;
  notes: string;
}

export const vaultSaveProject = (draft: ProjectDraft): Promise<string> => call("vault_save_project", { draft });
export const vaultOrderProjects = (ids: string[]): Promise<void> => call("vault_order_projects", { ids });
export const vaultRemoveProject = (id: string, items: "keep_items" | "trash_items"): Promise<void> =>
  call("vault_remove_project", { id, items });

export interface VaultSettings {
  /** 0 for never. */
  lock_after_minutes: number;
  lock_on_sleep: boolean;
  /** 0 for never. */
  clear_clipboard_seconds: number;
}

export const vaultSettings = (): Promise<VaultSettings> => call("vault_settings");
export const vaultSaveSettings = (settings: VaultSettings): Promise<void> =>
  call("vault_save_settings", { settings });

export type ImportSource =
  | "cipi_backup"
  | "cipi_json"
  | "cipi_csv"
  | "one_password"
  | "bitwarden"
  | "last_pass"
  | "chrome"
  | "safari"
  | "firefox"
  | "key_pass"
  | "dashlane"
  | "proton_pass"
  | "nord_pass"
  | "ssh_config"
  | "other_csv";

export type ImportColumn =
  | "ignore"
  | "name"
  | "url"
  | "username"
  | "password"
  | "totp"
  | "notes"
  | "project"
  | "folder"
  | "tags"
  | "favorite"
  | "field"
  | "hidden_field"
  | "kind"
  | "field_lines"
  | "created"
  | "updated";

export type ImportMode = "merge" | "replace";

export interface ImportPlacement {
  project: { to: "keep" } | { to: "project"; id: string } | { to: "new"; name: string };
  groups: "folders" | "projects";
}

export interface PlannedItem {
  id: string;
  kind: ItemKind;
  name: string;
  detail: string;
  project: string | null;
  folder: string;
  /** What taking it does. */
  action: "add" | "update" | "nothing";
  because: "new" | "newer" | "same" | "older" | "duplicate" | "similar" | "trashed";
  /** The item it was compared with. */
  twin: string | null;
  taken: boolean;
}

export interface ImportOutcome {
  added: number;
  updated: number;
  skipped: number;
  removed: number;
  projects: number;
  queries: number;
  snippets: number;
  hosts: number;
}

/** An import in progress. The contents stay in Rust. */
export interface VaultImport {
  file: string;
  source: ImportSource;
  step: "passphrase" | "columns" | "preview";
  made_at: number | null;
  columns: { header: string; sample: string; column: ImportColumn }[];
  has_folders: boolean;
  has_projects: boolean;
  placement: ImportPlacement;
  mode: ImportMode;
  plan: {
    items: PlannedItem[];
    projects: { name: string; new: boolean; items: number }[];
    removed: Reference[];
    outcome: ImportOutcome;
  };
  left_out: { name: string; reason: string }[];
}

/** Reads a file; `~/` is the home. Nothing changes until `vaultImportApply`. */
export const vaultImportOpen = (path: string): Promise<VaultImport> => call("vault_import_open", { path });
export const vaultImportState = (): Promise<VaultImport | null> => call("vault_import_state");
export const vaultImportPassphrase = (passphrase: string): Promise<VaultImport> =>
  call("vault_import_passphrase", { passphrase });
export const vaultImportColumns = (columns: ImportColumn[]): Promise<VaultImport> =>
  call("vault_import_columns", { columns });
export const vaultImportArrange = (placement: ImportPlacement, mode: ImportMode): Promise<VaultImport> =>
  call("vault_import_arrange", { placement, mode });
export const vaultImportChoose = (ids: string[], taken: boolean): Promise<VaultImport> =>
  call("vault_import_choose", { ids, taken });
export const vaultImportApply = (): Promise<ImportOutcome> => call("vault_import_apply");
export const vaultImportCancel = (): Promise<void> => call("vault_import_cancel");
/** Deletes the file that was just imported, and only that one. */
export const vaultImportDeleteFile = (): Promise<void> => call("vault_import_delete_file");

export type ExportSelection =
  | { what: "all" }
  /** Null stands for the items without a project. */
  | { what: "projects"; ids: (string | null)[] }
  | { what: "items"; ids: string[] };

/** Both return how many items were written. */
export const vaultExportBackup = (path: string, passphrase: string, selection: ExportSelection): Promise<number> =>
  call("vault_export_backup", { path, passphrase, selection });
export const vaultExportPlain = (
  path: string,
  format: "json" | "csv" | "spreadsheet",
  selection: ExportSelection,
  password: string | null,
): Promise<number> => call("vault_export_plain", { path, format, selection, password });
